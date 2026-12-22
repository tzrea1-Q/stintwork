// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineRows.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code packages/client-runtime/src/work-log/presentation.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineFollow.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  approvalReopenState,
  type GateWorkItem,
  pendingStintPermissions,
  permissionPlanDetails,
  type Stint,
  type StintEvent,
  type StintSummary,
  type WorkflowDefinition,
} from "@stintwork/core";

import { toolGroupSummaryParts } from "./summary";

type Decision = Record<string, unknown> & { at: string };
type Visit = {
  stage: string;
  stints: StintSummary[];
  approved?: Decision;
  reopened?: Decision;
  result?: "passed" | "stale" | "unknown";
};

export function stageVisits(
  item: GateWorkItem,
  workflow: WorkflowDefinition,
  segments: StintSummary[],
) {
  const events: {
    stage: string;
    time: number;
    stint?: StintSummary;
    approved?: Decision;
    reopened?: Decision;
    superseded?: boolean;
  }[] = segments.map((stint) => ({
    stage: stint.stage,
    time: item.activeStint?.id === stint.id ? Infinity : Date.parse(stint.startedAt),
    stint,
  }));
  for (const { id: stage, gate } of workflow.stages) {
    const record = item.stages[stage];
    if (!record || gate === "merge") continue;
    const earlier: unknown[] = Array.isArray(record.superseded) ? record.superseded : [];
    for (const entry of [...earlier, record]) {
      if (!entry || typeof entry !== "object") continue;
      for (const field of ["approved", "reopened"] as const) {
        const decision = (entry as Record<string, unknown>)[field];
        if (
          !decision ||
          typeof decision !== "object" ||
          !("at" in decision) ||
          typeof decision.at !== "string" ||
          !Number.isFinite(Date.parse(decision.at))
        )
          continue;
        events.push({
          stage,
          time: Date.parse(decision.at),
          [field]: decision,
          superseded: entry !== record,
        });
      }
    }
  }
  const visits: Visit[] = [];
  function visitFor(stage: string, reopen = false): Visit {
    const last = visits.at(-1);
    if (!reopen && last?.stage === stage && !last.approved) return last;
    const visit: Visit = { stage, stints: [] };
    visits.push(visit);
    return visit;
  }
  for (const { stage, stint, approved, reopened, superseded } of events.sort(
    (left, right) => left.time - right.time,
  )) {
    const last = visits.at(-1);
    if (reopened && last?.approved) {
      const next = workflow.stages[workflow.stages.findIndex(({ id }) => id === last.stage) + 1];
      if (next) visitFor(next.id);
    }
    const visit = visitFor(stage, !!reopened);
    if (stint) visit.stints.push(stint);
    if (reopened) visit.reopened = reopened;
    if (approved) {
      visit.approved = approved;
      const state = approvalReopenState(item.stages, workflow.stages, stage);
      visit.result =
        superseded ||
        state === "stale" ||
        approved.state === "stale" ||
        approved.remoteState === "stale"
          ? "stale"
          : state === "unknown" ||
              approved.state === "unknown" ||
              approved.remoteState === "unknown" ||
              (item.github && approved.remoteState !== "current") ||
              typeof approved.by !== "string" ||
              !approved.by.trim() ||
              typeof approved.commit !== "string" ||
              !approved.commit.trim()
            ? "unknown"
            : "passed";
    }
  }
  if (item.stage) visitFor(item.stage);
  return visits;
}

type WorkEvent = Extract<StintEvent, { type: "thought" | "tool_call" | "file_edit" }>;
export type TimelineRow =
  | { kind: "message"; event: StintEvent; final?: boolean }
  | { kind: "work-single"; events: WorkEvent[] }
  | {
      kind: "work-toggle" | "work-live";
      events: WorkEvent[];
      groupId: string;
      expanded: boolean;
      summary: ReturnType<typeof toolGroupSummaryParts>;
      hasFailure: boolean;
      latestInProgress?: WorkEvent;
    }
  | { kind: "worktree-setup"; events: StintEvent[]; duration?: number }
  | { kind: "turn-fold"; rows: TimelineRow[]; duration?: number; endedAt?: string }
  | { kind: "working"; startedAt?: string }
  | { kind: "attempt-fold" };

function isSetup(event: StintEvent): boolean {
  if (event.type !== "message") return false;
  const code = event.message?.code ?? "";
  return (
    event.id.startsWith("agent-preparation-") ||
    event.id.startsWith("setup-") ||
    code.startsWith("agent.source.") ||
    code.startsWith("agent.reason.") ||
    [
      "agent.executableDetails",
      "stream.wroteWorkflow",
      "stream.installDependencies",
      "stream.dependenciesReady",
    ].includes(code)
  );
}

/** Group work on either side of messages, retaining pending permission records outside folds. */
export function deriveTimelineRows(
  stint: Pick<Stint, "events" | "status" | "waiting" | "finishing"> &
    Partial<
      Pick<
        Stint,
        | "startedAt"
        | "endedAt"
        | "firstAgentTurnAt"
        | "currentTurnStartedAt"
        | "handoff"
        | "recovery"
      >
    >,
  expandedWorkGroupIds: ReadonlySet<string> = new Set(),
): TimelineRow[] {
  if (stint.status === "preparation-failed") return [{ kind: "attempt-fold" }];
  const rows: TimelineRow[] = [];
  const setup: StintEvent[] = [];
  const requests = new Set(
    stint.events
      .filter((event) => event.type === "permission_request")
      .map((event) => JSON.stringify([event.requestId, event.attemptId])),
  );
  const pendingPermission = pendingStintPermissions(stint).length > 0;
  const pendingQuestions = new Set<string>();
  for (const event of stint.events) {
    if (event.type === "question_request") pendingQuestions.add(event.requestId);
    if (event.type === "question_answer") pendingQuestions.delete(event.requestId);
  }
  const working = stint.status === "running" && !stint.waiting && !stint.finishing;

  const pendingRequests = pendingStintPermissions(stint);
  const pendingTools = new Set(
    pendingRequests.map((request) => request.toolCallId).filter(Boolean),
  );
  let pendingRows: TimelineRow[] = [];
  let turn: TimelineRow[] = [];
  let work: WorkEvent[] = [];
  const openPermissions = new Set<string>();
  const openQuestions = new Set<string>();
  let startedAt = stint.firstAgentTurnAt ?? stint.startedAt;
  const workRow = (events: WorkEvent[], live: boolean): TimelineRow => {
    if (!live && events.length === 1 && events[0].type !== "thought")
      return { kind: "work-single", events };
    const first = events[0];
    const groupId = `work-group:${first.type === "thought" ? first.id : first.toolCallId}`;
    const latestInProgress = [...events]
      .reverse()
      .find((event) => event.type === "tool_call" && event.status === "in_progress");
    return {
      kind: live ? "work-live" : "work-toggle",
      events,
      groupId,
      expanded: expandedWorkGroupIds.has(groupId),
      summary: toolGroupSummaryParts(events),
      hasFailure:
        [...events].reverse().find((event) => event.type === "tool_call")?.status === "failed",
      ...(latestInProgress ? { latestInProgress } : {}),
    };
  };
  const flushWork = (live = false) => {
    if (work.length) turn.push(workRow(work, live));
    work = [];
  };
  const flushTurn = (finished: boolean, endedAt?: string | null) => {
    flushWork(!finished);
    turn.push(...pendingRows);
    pendingRows = [];
    const queued = turn.filter(
      (row) =>
        row.kind === "message" &&
        row.event.type === "developer_message" &&
        row.event.delivery === "queued",
    );
    turn = turn.filter((row) => !queued.includes(row));
    if (!finished) rows.push(...turn);
    else if (turn.length) {
      const duration = startedAt && endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : NaN;
      startedAt = undefined;
      let fold: Extract<TimelineRow, { kind: "turn-fold" }> | undefined;
      let firstFold: typeof fold;
      const start = rows.length;
      let lastMessage: Extract<TimelineRow, { kind: "message" }> | undefined;
      for (const row of turn) {
        if (
          row.kind === "message" &&
          (row.event.type === "message" ||
            row.event.type === "developer_message" ||
            row.event.type === "permission_request" ||
            row.event.type === "permission" ||
            row.event.type === "other")
        ) {
          rows.push(row);
          if (row.event.type === "message" && !row.event.message) lastMessage = row;
          fold = undefined;
        } else {
          if (!fold) {
            fold = { kind: "turn-fold", rows: [] };
            firstFold ??= fold;
            rows.push(fold);
          }
          fold.rows.push(row);
        }
      }
      if (lastMessage) lastMessage.final = true;
      if (Number.isFinite(duration) && duration >= 0) {
        if (firstFold) {
          firstFold.duration = duration;
          if (endedAt) firstFold.endedAt = endedAt;
        } else
          rows.splice(start, 0, {
            kind: "turn-fold",
            rows: [],
            duration,
            ...(endedAt ? { endedAt } : {}),
          });
      }
    }
    rows.push(...queued);
    turn = [];
  };
  const requestedSettings = new Map<unknown, unknown>();
  for (const event of stint.events) {
    if (event.type === "message" && event.collection) continue;
    let appliedChoice = false;
    if (event.type === "other") {
      const { setting, value, source } = event.update;
      if (event.kind === "settings_requested" && source !== "start" && source !== "manual")
        requestedSettings.set(setting, value);
      if (event.kind === "settings_applied") {
        appliedChoice = requestedSettings.get(setting) === value && requestedSettings.has(setting);
        if (appliedChoice) requestedSettings.delete(setting);
      }
      if (event.kind === "settings_cancelled" || event.kind === "settings_unavailable")
        requestedSettings.delete(setting);
    }
    if (
      appliedChoice ||
      (event.type === "other" &&
        ["settings_unavailable", "settings_carried"].includes(event.kind)) ||
      (event.type === "message" && event.message?.code === "agent.settingUnavailable")
    ) {
      flushTurn(false);
      rows.push({ kind: "message", event });
      continue;
    }
    if (isSetup(event)) {
      setup.push(event);
      continue;
    }
    if (event.type === "reply_delivery") continue;
    if (event.type === "other") {
      if (event.kind === "attempt_boundary") {
        flushWork();
        continue;
      }
      // Protocol bookkeeping and telemetry are not conversation events.
      if (
        [
          "settings_applied",
          "settings_requested",
          "settings_cancelled",
          "config_option_update",
          "model_options_probe",
          "sequence_selection_started",
          "sequence_selection_evaluated",
          "sequence_unattended_finish",
          "usage_update",
          "available_commands_update",
          "current_mode_update",
          "session_info_update",
          "user_message_chunk",
          "agent_message_chunk",
          "agent_thought_chunk",
          "plan_update",
          "plan_removed",
          "compaction_update",
          "compaction_summary_chunk",
          "subagent_update",
          "session_message",
          "session_message_chunk",
        ].includes(event.kind)
      )
        continue;
    }
    if (event.type === "permission_request" && !event.automatic)
      openPermissions.add(event.requestId);
    if (
      event.type === "permission" &&
      event.requestId &&
      (event.decision.outcome !== "selected" || !event.attemptId)
    )
      openPermissions.delete(event.requestId);
    if (event.type === "permission_delivery") openPermissions.delete(event.requestId);
    if (event.type === "question_request") openQuestions.add(event.requestId);
    if (event.type === "question_answer") openQuestions.delete(event.requestId);
    if (event.type === "permission_delivery") continue;
    if (event.type === "conversation_state") {
      if (
        event.state === "waiting" &&
        !(stint.status === "running" && (openPermissions.size || openQuestions.size))
      ) {
        flushTurn(true, event.at);
      }
      if (event.state === "working") {
        startedAt = event.at;
      }
      if (event.state === "finishing" && !startedAt) startedAt = event.at;
      continue;
    }
    if (
      event.type === "permission" &&
      event.requestId &&
      requests.has(JSON.stringify([event.requestId, event.attemptId]))
    )
      continue;
    if (event.type === "tool_call" && pendingTools.has(event.toolCallId)) continue;
    if (event.type === "permission_request" && permissionPlanDetails(event.details) === undefined) {
      if (
        pendingRequests.some(
          (request) =>
            request.requestId === event.requestId && request.attemptId === event.attemptId,
        )
      ) {
        pendingRows.push({ kind: "message", event });
        continue;
      }
      if (
        event.toolCallId &&
        stint.events.some(
          (entry) => entry.type === "tool_call" && entry.toolCallId === event.toolCallId,
        )
      )
        continue;
    }
    if (event.type === "thought" || event.type === "tool_call" || event.type === "file_edit") {
      if (event.type === "thought" && !event.text.trim()) continue;
      work.push(event);
      continue;
    }
    flushWork(event.type === "developer_message" && event.delivery === "queued" && working);
    // A queued reply has not started another turn yet.
    if (event.type === "developer_message" && event.delivery !== "queued") {
      flushTurn(true);
      rows.push({ kind: "message", event });
    } else {
      if (!startedAt && event.type === "message" && event.at) startedAt = event.at;
      turn.push({ kind: "message", event });
    }
  }
  flushTurn(
    !working && !(stint.status === "running" && (pendingPermission || pendingQuestions.size > 0)),
    stint.endedAt,
  );
  const lastLive = rows.map((row) => row.kind).lastIndexOf("work-live");
  for (let index = 0; index <= lastLive; index++) {
    const row = rows[index];
    if (
      row.kind === "work-live" &&
      (index < lastLive ||
        rows
          .slice(index + 1)
          .some(
            (next) =>
              next.kind === "message" &&
              (next.event.type !== "developer_message" || next.event.delivery !== "queued"),
          ))
    )
      rows[index] = workRow(row.events, false);
  }
  const visibleLive =
    stint.status === "running" &&
    !stint.finishing &&
    (!stint.waiting || pendingPermission || pendingQuestions.size > 0);
  if (visibleLive) {
    const latestWorking = [...stint.events]
      .reverse()
      .find((event) => event.type === "conversation_state" && event.state === "working");
    const turnStart =
      stint.currentTurnStartedAt ??
      (latestWorking?.type === "conversation_state" ? latestWorking.at : undefined) ??
      (!stint.events.some((event) => event.type === "developer_message")
        ? stint.firstAgentTurnAt
        : undefined);
    const header = rows
      .map(
        (row) =>
          row.kind === "message" &&
          row.event.type === "developer_message" &&
          (row.event.delivery === undefined || row.event.delivery === "delivered"),
      )
      .lastIndexOf(true);
    rows.splice(header + 1, 0, { kind: "working", startedAt: turnStart });
  }
  if (setup.length) {
    const firstWorking = stint.events.find(
      (event) => event.type === "conversation_state" && event.state === "working" && event.at,
    );
    const firstAgentTurnAt =
      stint.firstAgentTurnAt ??
      (firstWorking?.type === "conversation_state" ? firstWorking.at : undefined);
    const duration =
      stint.startedAt && firstAgentTurnAt
        ? Date.parse(firstAgentTurnAt) - Date.parse(stint.startedAt)
        : NaN;
    rows.unshift({
      kind: "worktree-setup",
      events: setup,
      ...(Number.isFinite(duration) && duration >= 0 ? { duration } : {}),
    });
  }
  return rows;
}

export function resolveTimelineIsAtEnd(
  contentLength: number,
  scroll: number,
  scrollLength: number,
): boolean {
  return contentLength - scroll - scrollLength <= 40;
}

export function followAfterScroll(following: boolean, atEnd: boolean, navigated: boolean): boolean {
  return atEnd || (following && !navigated);
}

export function followAfterDisclosureScroll(atEnd: boolean, navigatedToEnd: boolean): boolean {
  return atEnd && navigatedToEnd;
}

export function resolveDisclosureScrollTop(
  scrollTop: number,
  currentOffset: number,
  anchorOffset: number,
): number {
  return scrollTop + currentOffset - anchorOffset;
}

export function shouldFollowWorkGroupAppend(
  previous: readonly { id: string }[],
  entries: readonly { id: string }[],
  distanceFromEnd: number,
): boolean {
  return (
    previous.length > 0 &&
    entries.length > previous.length &&
    distanceFromEnd <= 1 &&
    previous.every((entry, index) => entry.id === entries[index]?.id)
  );
}
