// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineRows.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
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
  | { kind: "message"; event: StintEvent }
  | { kind: "work-toggle" | "work-live" | "work-single"; events: WorkEvent[] }
  | { kind: "worktree-setup"; events: StintEvent[]; duration?: number }
  | { kind: "turn-fold"; rows: TimelineRow[]; duration?: number }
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

/** Translate only handoff headings for display; the recorded machine headings remain unchanged. */
export function localizeHandoffHeadings(
  text: string,
  labels: { whereIStopped: string; unresolved: string; suggestedNext: string },
) {
  const headings: Record<string, string> = {
    "Where I stopped": labels.whereIStopped,
    Unresolved: labels.unresolved,
    "Suggested next": labels.suggestedNext,
  };
  let fence = "";
  return text
    .split("\n")
    .map((line) => {
      const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length) fence = "";
        return line;
      }
      const match = !fence && /^(## )(Where I stopped|Unresolved|Suggested next)(\s*)$/.exec(line);
      return match ? `${match[1]}${headings[match[2]]}${match[3]}` : line;
    })
    .join("\n");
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
): TimelineRow[] {
  if (stint.status === "preparation-failed") return [{ kind: "attempt-fold" }];
  const rows: TimelineRow[] = [];
  const setup: StintEvent[] = [];
  const handoff = stint.handoff;
  const handoffMessages = new Set<StintEvent>();
  if (handoff) {
    for (let start = stint.events.length - 1; start >= 0; start--) {
      const first = stint.events[start];
      if (first.type !== "message" || !/^## Where I stopped\s*$/m.test(first.text)) continue;
      let text = "";
      let previous = "";
      const messages: StintEvent[] = [];
      for (let index = start; index < stint.events.length; index++) {
        const event = stint.events[index];
        if (event.type === "developer_message" || event.type === "conversation_state") break;
        if (event.type !== "message") continue;
        const part = event.text.replace(/\r\n?/g, "\n");
        text +=
          messages.length && part.startsWith("#") && !previous.endsWith("\n") ? `\n${part}` : part;
        previous = part;
        messages.push(event);
        if (
          ["Where I stopped", "Unresolved", "Suggested next"].every((heading) =>
            text.split("\n").some((line) => line.trim() === `## ${heading}`),
          ) &&
          [handoff.stoppedAt, handoff.unresolved, handoff.nextStep].every((section) =>
            text.includes(section.replace(/\r\n?/g, "\n")),
          )
        ) {
          for (const message of messages) handoffMessages.add(message);
          break;
        }
      }
      if (handoffMessages.size) break;
    }
  }
  const requests = new Set(
    stint.events
      .filter((event) => event.type === "permission_request")
      .map((event) => event.requestId),
  );
  const pendingPermission = pendingStintPermissions(stint).length > 0;
  // Agent message ids are numeric; setup messages may also precede the first work marker.
  const firstWorkMarker = stint.events.findIndex(
    (event) => event.type === "conversation_state" && event.state === "working",
  );
  const firstAgentOutput = stint.events.findIndex(
    (event) =>
      event.type === "thought" ||
      event.type === "tool_call" ||
      event.type === "file_edit" ||
      event.type === "plan" ||
      event.type === "permission_request" ||
      event.type === "question_request" ||
      event.type === "question_answer" ||
      event.type === "developer_message" ||
      (event.type === "message" && !isSetup(event) && /^\d+$/.test(event.id)) ||
      (event.type === "conversation_state" && event.state !== "working"),
  );
  const firstBoundary =
    firstWorkMarker < 0
      ? firstAgentOutput
      : firstAgentOutput < 0
        ? firstWorkMarker
        : Math.min(firstWorkMarker, firstAgentOutput);
  const preparationEnd =
    firstBoundary < 0
      ? stint.events.some(isSetup)
        ? stint.events.length
        : -1
      : firstBoundary === firstAgentOutput &&
          stint.events[firstBoundary].type !== "message" &&
          !stint.events.slice(0, firstBoundary).some(isSetup)
        ? -1
        : firstBoundary;
  const pendingQuestions = new Set<string>();
  for (const event of stint.events) {
    if (event.type === "question_request") pendingQuestions.add(event.requestId);
    if (event.type === "question_answer") pendingQuestions.delete(event.requestId);
  }
  const working = stint.status === "running" && !stint.waiting && !stint.finishing;

  let turn: TimelineRow[] = [];
  let work: WorkEvent[] = [];
  const openPermissions = new Set<string>();
  const openQuestions = new Set<string>();
  let startedAt = stint.firstAgentTurnAt ?? stint.startedAt;
  const flushWork = (live = false) => {
    if (work.length)
      turn.push({
        kind: live
          ? "work-live"
          : work.length === 1 && work[0].type !== "thought"
            ? "work-single"
            : "work-toggle",
        events: work,
      });
    work = [];
  };
  const flushTurn = (finished: boolean, endedAt?: string | null) => {
    flushWork(!finished);
    if (finished) {
      const queued = turn.filter(
        (row) =>
          row.kind === "message" &&
          row.event.type === "developer_message" &&
          row.event.delivery === "queued",
      );
      turn = turn.filter((row) => !queued.includes(row));
      const last = turn
        .map((row) => row.kind === "message" && row.event.type === "message")
        .lastIndexOf(true);
      const finalMessage = last < 0 ? undefined : turn[last];
      const folded = finalMessage ? turn.filter((_, index) => index !== last) : turn;
      const duration = startedAt && endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : NaN;
      if (turn.length) {
        rows.push({
          kind: "turn-fold",
          rows: folded,
          ...(Number.isFinite(duration) && duration >= 0 ? { duration } : {}),
        });
        startedAt = undefined;
      }
      if (finalMessage) rows.push(finalMessage);
      rows.push(...queued);
    } else rows.push(...turn);
    turn = [];
  };
  const requestedSettings = new Map<unknown, unknown>();
  for (const [index, event] of stint.events.entries()) {
    if (handoffMessages.has(event)) continue;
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
    if (isSetup(event) || (event.type === "message" && index < preparationEnd)) {
      setup.push(event);
      continue;
    }
    if (event.type === "other" || event.type === "reply_delivery") {
      if (event.type === "other" && event.kind === "attempt_boundary") flushWork();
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
    if (event.type === "permission" && event.requestId && requests.has(event.requestId)) continue;
    if (event.type === "thought" || event.type === "tool_call" || event.type === "file_edit") {
      if (event.type === "thought" && !event.text.trim()) continue;
      if (event.type === "tool_call" && event.status === "failed") {
        flushWork();
        work.push(event);
        flushWork();
        continue;
      }
      work.push(event);
      continue;
    }
    // Keep the tool that raised a pending approval beside its approval row.
    const lastWork = work.at(-1);
    if (
      event.type === "permission_request" &&
      permissionPlanDetails(event.details) === undefined &&
      work.length > 1 &&
      lastWork?.type === "tool_call" &&
      lastWork.toolCallId === event.toolCallId
    ) {
      work.pop();
      flushWork();
      work.push(lastWork);
    }
    flushWork(event.type === "developer_message" && event.delivery === "queued" && working);
    if (event.type === "developer_message") {
      // A queued reply has not started another turn yet.
      if (event.delivery === "queued") turn.push({ kind: "message", event });
      else {
        flushTurn(true);
        rows.push({ kind: "message", event });
      }
    } else if (
      event.type === "permission_request" ||
      event.type === "question_request" ||
      event.type === "question_answer" ||
      event.type === "permission" ||
      event.type === "plan"
    ) {
      turn.push({ kind: "message", event });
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
      rows[index] = {
        ...row,
        kind:
          row.events.length === 1 && row.events[0].type !== "thought"
            ? "work-single"
            : "work-toggle",
      };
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
