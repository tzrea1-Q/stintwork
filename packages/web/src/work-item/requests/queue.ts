// SPDX-License-Identifier: Apache-2.0

import {
  approvalReopenState,
  activeStints,
  stageHistory,
  pausedTickets,
  type Stint,
  type AttentionItem,
  gateReadiness,
  gateStints,
  implementTicketGate,
  type HandoffUnresolvedAttentionItem,
  type ProjectSnapshot,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  type WorkflowDefinitions,
} from "@stintwork/core";
import type { BoardWorkItem } from "../../WorkItemCard";
import { stageVisits } from "../timeline/rows";

type Permission = ReturnType<typeof pendingStintPermissions>[number];
type Gate = ReturnType<typeof gateReadiness>;
export type DeveloperRequest =
  | { kind: "permission"; stint: Stint; id: string; request: Permission }
  | {
      kind: "question";
      stint: Stint;
      id: string;
      request: ReturnType<typeof pendingStintQuestions>[number];
    }
  | { kind: "ship"; id: string }
  | { kind: "conflict-merge"; id: string }
  | {
      kind: "recovery";
      id: string;
      mode: "retry" | "resume";
      source?: { ticket: number; id?: string; resolving?: boolean };
      failedTicket?: BoardWorkItem["stints"][number];
    }
  | { kind: "restart"; id: string; stint: BoardWorkItem["stints"][number] }
  | { kind: "handoff-unresolved"; id: string; handoff: HandoffUnresolvedAttentionItem }
  | { kind: "resend"; stint: Stint; id: string; replyId: string; text: string }
  | { kind: "reply"; stint: Stint; id: string }
  | { kind: "start-stage"; id: string; stage: string }
  | { kind: "close-stage"; id: string; gate: Gate }
  | {
      kind: "memory-proposal";
      id: string;
      proposal: NonNullable<BoardWorkItem["memoryProposals"]>[number];
    };

export function unmetStageConditions(gate: Gate) {
  return gate.conditions.filter(
    (condition) =>
      !condition.ready &&
      !(condition.id === "review" && condition.label.code === "gate.reviewMissing"),
  );
}

export function developerRequests(
  item: BoardWorkItem,
  workflows: WorkflowDefinitions,
  attentionItems: readonly AttentionItem[] = [],
): DeveloperRequest[] {
  if (item.merged || item.missingWorktree) return [];
  const active = item.activeStint;
  const running = activeStints(item).sort(
    (a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
  );
  const requests: DeveloperRequest[] = [];
  const replies: DeveloperRequest[] = [];
  const resends: DeveloperRequest[] = [];
  for (const active of running) {
    const pending: DeveloperRequest[] = [
      ...pendingStintQuestions(active).map((request) => ({
        kind: "question" as const,
        stint: active,
        id: `question:${JSON.stringify([active.id, request.requestId])}`,
        request,
      })),
      ...pendingStintPermissions(active).map((request) => ({
        kind: "permission" as const,
        stint: active,
        id: `permission:${JSON.stringify([active.id, request.logicalRequestId ?? request.requestId])}`,
        request,
      })),
    ];
    pending.sort((a, b) => {
      const position = (request: DeveloperRequest) =>
        active.events.findIndex(
          (event) =>
            (request.kind === "question" &&
              event.type === "question_request" &&
              event.requestId === request.request.requestId) ||
            (request.kind === "permission" &&
              event.type === "permission_request" &&
              event.requestId === request.request.requestId &&
              event.attemptId === request.request.attemptId),
        );
      return position(a) - position(b);
    });
    requests.push(...pending);
    if (
      active.status === "running" &&
      !active.finishing &&
      (!active.recovery?.state || active.recovery.state === "resumed") &&
      !item.hasCloseStageProgress &&
      !item.recoveryCleanupBlocked
    ) {
      const messages = active.events.filter((event) => event.type === "developer_message");
      if (
        active.waiting &&
        !(item.sequence && active.ticket !== null && pending.length > 0) &&
        !messages.some((message) => message.delivery === "queued")
      )
        replies.push({ kind: "reply", stint: active, id: `reply:${active.id}` });
      const sent = new Set(messages.map(({ id }) => id));
      for (const [index, message] of messages.entries()) {
        if (message.delivery !== "uncertain") continue;
        // The replies endpoint deduplicates by id. Keep retries stable across reloads,
        // even for original ids near the 200-character limit.
        const replyId = `resend:${index}:${message.id}`.slice(0, 200);
        if (!sent.has(replyId))
          resends.push({
            stint: active,
            kind: "resend",
            id: `resend:${JSON.stringify([active.id, message.id])}`,
            replyId,
            text: message.text,
          });
      }
    }
  }
  const priority = (request: DeveloperRequest) =>
    request.kind === "permission" && permissionPlanDetails(request.request.details) === undefined
      ? 0
      : 1;
  requests.sort((a, b) => priority(a) - priority(b));
  const proposals =
    item.memoryProposals ??
    attentionItems.filter(
      (entry): entry is Extract<AttentionItem, { kind: "memory-proposal" }> =>
        entry.kind === "memory-proposal" && entry.workItem === item.slug,
    );
  const gate = gateReadiness(item, workflows);
  const stage = workflows[item.workflow].stages.find((entry) => entry.id === item.stage);
  const unmet = unmetStageConditions(gate);
  const exclusive = running.length === 1 && replies.length > 0 && stage?.gate !== "evidence";
  const earlyReply =
    replies.length > 0 && active?.stage === item.stage && requests.length === 0 && unmet.length > 0;
  if (earlyReply && !exclusive) requests.push(...replies);
  const stageStints = gateStints(item, workflows);
  const stageStint =
    active && active.stage === item.stage && active.ticket === null ? active : stageStints.at(-1);
  if (item.conflictMerge && !active && !item.stints.some((stint) => stint.status === "running"))
    requests.push({ kind: "conflict-merge", id: `conflict-merge:${item.slug}` });
  const ticketGate = implementTicketGate(item, workflows);
  const intent = item.nextStart;
  const paused = item.sequence?.state === "paused" ? item.sequence : undefined;
  if (
    !(ticketGate && gate.ready) &&
    (!active ||
      paused?.reason === "merge-blocked" ||
      (!item.github &&
        stage?.column === "implement" &&
        (paused?.reason === "stint-ended" ||
          paused?.reason === "stint-failed" ||
          paused?.reason === "start-failed"))) &&
    !item.conflictMerge &&
    !item.hasCloseStageProgress &&
    !item.recoveryCleanupBlocked &&
    stage &&
    stage.gate !== "merge"
  ) {
    const retry =
      intent &&
      intent.workItem === item.slug &&
      intent.targetStage === stage.id &&
      ["blocked", "failed", "uncertain"].includes(intent.state) &&
      item.reviewRound?.reason !== "checkpoint-moved" &&
      (!paused || (paused.reason === "start-failed" && paused.ticket === intent.ticket));
    if (active && (paused?.reason === "stint-failed" || paused?.reason === "stint-ended")) {
      for (const failedTicket of pausedTickets(
        stageHistory(item, workflows),
        stage.id,
        intent?.scope,
      ).values())
        requests.push({
          kind: "recovery",
          mode: "resume",
          id: `recovery:${failedTicket.id}`,
          failedTicket,
        });
    } else if (retry || paused) {
      const merge =
        paused?.reason === "merge-blocked" ? (paused.conflict ?? paused.verification) : undefined;
      const target =
        paused?.reason === "merge-blocked" ? (merge?.stintId ?? paused.ticket) : paused;
      const ticket = retry
        ? intent.ticket
        : paused && paused.reason !== "no-eligible" && "ticket" in paused
          ? paused.ticket
          : undefined;
      const resolution = merge?.resolution;
      const resolving = resolution && resolution.state !== "waiting";
      const id = retry
        ? intent.attempts.at(-1)?.id
        : resolving
          ? resolution.id
          : (merge?.stintId ??
            stageHistory(item, workflows).find(
              (s) => s.ticket === ticket && !s.cause?.ticketResolution,
            )?.id);
      requests.push({
        kind: "recovery",
        mode: retry ? "retry" : "resume",
        ...(ticket ? { source: { ticket, id, resolving } } : {}),
        id: `recovery:${JSON.stringify([item.slug, stage.id, retry ? intent.startId : target])}`,
      });
    } else if (
      (!intent || !["ready", "starting", "close-pending", "uncertain"].includes(intent.state)) &&
      (stageStint?.status === "interrupted" ||
        item.stints.some(
          (stint) => stint.stage === stage.id && stint.status === "preparation-failed",
        ))
    ) {
      // Gate evidence excludes preparation attempts. Only the latest attempt in this visit
      // can offer a fresh brief after a manual start or restart recovery failed.
      const latest = stageVisits(item, workflows[item.workflow], item.stints).at(-1)?.stints.at(-1);
      if (
        latest &&
        ((latest.status === "preparation-failed" && !latest.cause) ||
          (latest.status === "interrupted" && latest.recovery?.state === "fallback"))
      ) {
        requests.push({ kind: "restart", id: `restart:${latest.id}`, stint: latest });
      }
    }
  }
  const finishedTickets =
    paused?.reason !== "awaiting-merge" &&
    paused?.reason !== "merge-blocked" &&
    stage?.column === "implement" &&
    !active &&
    stageStints.length > 0 &&
    stageStints.some((stint) => stint.ticket !== null) &&
    stageStints.at(-1)?.status === "finished" &&
    !!stageStints.at(-1)?.checkpointCommit &&
    !!stageStints.at(-1)?.handoff &&
    item.tickets.every((ticket) => ticket.resolved);
  const closableStageStint =
    stageStint &&
    stageStint.ticket === null &&
    ((stageStint.status === "running" && !!active && (active.waiting || active.finishing)) ||
      stageStint.status === "finished" ||
      stageStint.status === "stopped" ||
      (stage?.gate === "evidence" && stageStint.status === "failed"));
  const close = ticketGate
    ? gate.ready || (!!item.hasCloseStageProgress && !ticketGate.blocker)
    : running.length <= 1 &&
      !item.conflictMerge &&
      !!item.stage &&
      (!item.reviewRound || item.reviewRound.phase === "waiting" || item.recoveryCleanupBlocked) &&
      (item.hasCloseStageProgress ||
        ((exclusive || earlyReply) && stage?.gate !== "merge" && gate.nextStage) ||
        (stage &&
          stage.gate !== "merge" &&
          gate.nextStage &&
          (finishedTickets || closableStageStint || (!active && stage.skill === null))));
  // A sequence waits because its ticket is not done, whatever the gate's own conditions say.
  const sequenceWaits = item.sequence?.state === "waiting";
  const showClose =
    close && !(exclusive && (unmet.some(({ id }) => id !== "memory") || sequenceWaits));
  if (exclusive && !showClose) requests.push(...replies);
  if (showClose)
    requests.push({
      kind: "close-stage",
      id: `gate-ready:${JSON.stringify([item.slug, item.stage])}`,
      gate,
    });
  requests.push(...resends);
  if (!earlyReply && !exclusive) requests.push(...replies);
  const covered = (stintId: string) => showClose && stageStints.some(({ id }) => id === stintId);
  for (const handoff of attentionItems) {
    if (
      handoff.kind === "handoff-unresolved" &&
      handoff.workItem === item.slug &&
      !covered(handoff.stintId)
    )
      requests.push({ kind: handoff.kind, id: handoff.id, handoff });
  }
  requests.push(
    ...proposals
      .filter((proposal) => !covered(proposal.stintId))
      .map((proposal) => ({
        kind: "memory-proposal" as const,
        id: proposal.id,
        proposal,
      })),
  );

  if (stage?.gate === "merge" && !showClose)
    requests.push({ kind: "ship", id: `ship:${item.slug}` });
  return requests;
}

export function additionalRequests(snapshot: ProjectSnapshot) {
  return snapshot.workItems.flatMap((workItem) => {
    if (workItem.missingWorktree) return [];
    const active = workItem.activeStint;
    const workflow = snapshot.workflows[workItem.workflow];
    const position = workflow?.stages.findIndex((stage) => stage.id === workItem.stage) ?? -1;
    const stage = workflow?.stages[position];
    const previous = workflow?.stages[position - 1];
    const requests = developerRequests(workItem, snapshot.workflows, snapshot.attentionItems);
    const start: DeveloperRequest[] =
      !active &&
      !workItem.merged &&
      !workItem.conflictMerge &&
      stage?.skill &&
      stage.gate !== "merge" &&
      !requests.some(({ kind }) => kind === "recovery" || kind === "restart") &&
      !["ready", "starting", "close-pending"].includes(workItem.nextStart?.state ?? "") &&
      previous &&
      workItem.stages[previous.id]?.approved &&
      approvalReopenState(workItem.stages, workflow.stages, previous.id) === "current" &&
      !workItem.stints.some(
        (stint) => stint.stage === stage.id && stint.status !== "preparation-failed",
      )
        ? [{ kind: "start-stage", id: `start-stage:${workItem.slug}`, stage: stage.id }]
        : [];
    return (
      [...requests, ...start]
        // These already have attention items from the project snapshot.
        .filter(
          (request) =>
            request.kind !== "permission" &&
            request.kind !== "memory-proposal" &&
            request.kind !== "handoff-unresolved",
        )
        .map((request) => ({ workItem, request }))
    );
  });
}

export function conversationAttentionItems(snapshot: ProjectSnapshot) {
  const closeItems = new Map(
    additionalRequests(snapshot)
      .filter(({ request }) => request.kind === "close-stage")
      .map(({ workItem }) => [
        workItem.slug,
        new Set(gateStints(workItem, snapshot.workflows).map(({ id }) => id)),
      ]),
  );
  return snapshot.attentionItems.filter(
    (item) =>
      !snapshot.workItems.some(
        (workItem) => workItem.slug === item.workItem && workItem.missingWorktree,
      ) &&
      !(
        item.workItem &&
        closeItems.has(item.workItem) &&
        (item.kind === "gate-ready" ||
          ((item.kind === "memory-proposal" || item.kind === "handoff-unresolved") &&
            closeItems.get(item.workItem)?.has(item.stintId)))
      ),
  );
}
