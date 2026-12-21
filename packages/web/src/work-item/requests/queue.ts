// SPDX-License-Identifier: Apache-2.0

import {
  type AttentionItem,
  gateReadiness,
  gateStints,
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
  | { kind: "permission"; id: string; request: Permission }
  | { kind: "question"; id: string; request: ReturnType<typeof pendingStintQuestions>[number] }
  | { kind: "ship"; id: string }
  | { kind: "conflict-merge"; id: string }
  | { kind: "recovery"; id: string; mode: "retry" | "resume" }
  | { kind: "restart"; id: string; stint: BoardWorkItem["stints"][number] }
  | { kind: "handoff-unresolved"; id: string; handoff: HandoffUnresolvedAttentionItem }
  | { kind: "resend"; id: string; replyId: string; text: string }
  | { kind: "reply"; id: string }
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
  if (item.merged) return [];
  const active = item.activeStint;
  const pendingPermissions = active ? pendingStintPermissions(active) : [];
  const permissionRequest = (request: Permission): DeveloperRequest => ({
    kind: "permission",
    id: `permission:${JSON.stringify([active?.id, request.logicalRequestId ?? request.requestId])}`,
    request,
  });
  const requests: DeveloperRequest[] = [];
  if (active)
    requests.push(
      ...pendingStintQuestions(active).map((request) => ({
        kind: "question" as const,
        id: `question:${JSON.stringify([active.id, request.requestId])}`,
        request,
      })),
    );
  requests.push(...pendingPermissions.map(permissionRequest));
  if (active)
    requests.sort((a, b) => {
      const position = (request: DeveloperRequest) =>
        active.events.findIndex(
          (event) =>
            (request.kind === "permission" &&
              event.type === "permission_request" &&
              (event.logicalRequestId ?? event.requestId) ===
                (request.request.logicalRequestId ?? request.request.requestId)) ||
            (request.kind === "question" &&
              event.type === "question_request" &&
              event.requestId === request.request.requestId),
        );
      const priority = (request: DeveloperRequest) =>
        request.kind === "permission" &&
        permissionPlanDetails(request.request.details) === undefined
          ? 0
          : 1;
      return priority(a) - priority(b) || position(a) - position(b);
    });

  const proposals =
    item.memoryProposals ??
    attentionItems.filter(
      (entry): entry is Extract<AttentionItem, { kind: "memory-proposal" }> =>
        entry.kind === "memory-proposal" && entry.workItem === item.slug,
    );
  const gate = gateReadiness(item, workflows);
  const stage = workflows[item.workflow].stages.find((entry) => entry.id === item.stage);
  const reply: DeveloperRequest | undefined =
    active?.status === "running" &&
    active.waiting &&
    !active.finishing &&
    (!active.recovery?.state || active.recovery.state === "resumed") &&
    !item.hasCloseStageProgress &&
    !item.recoveryCleanupBlocked &&
    !active.events.some(
      (event) => event.type === "developer_message" && event.delivery === "queued",
    )
      ? { kind: "reply", id: `reply:${active.id}` }
      : undefined;
  const earlyReply =
    !!reply &&
    active?.stage === item.stage &&
    requests.length === 0 &&
    unmetStageConditions(gate).length > 0;
  const exclusive = !!reply && stage?.gate !== "evidence";
  const blocking = unmetStageConditions(gate).filter((condition) => condition.id !== "memory");
  if (earlyReply && reply && !exclusive) requests.push(reply);
  const stageStints = gateStints(item, workflows);
  const stageStint =
    active && active.stage === item.stage && active.ticket === null ? active : stageStints.at(-1);
  if (item.conflictMerge && !active && !item.stints.some((stint) => stint.status === "running"))
    requests.push({ kind: "conflict-merge", id: `conflict-merge:${item.slug}` });
  const intent = item.nextStart;
  const paused = item.sequence?.state === "paused" ? item.sequence : undefined;
  if (
    !active &&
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
    if (retry || paused) {
      requests.push({
        kind: "recovery",
        mode: retry ? "retry" : "resume",
        id: `recovery:${JSON.stringify([item.slug, stage.id, retry ? intent.startId : paused])}`,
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
  const close =
    !item.conflictMerge &&
    !!item.stage &&
    (!item.reviewRound || item.reviewRound.phase === "waiting" || item.recoveryCleanupBlocked) &&
    (item.hasCloseStageProgress ||
      (((exclusive && !!reply) || requests.some((request) => request.kind === "reply")) &&
        stage?.gate !== "merge" &&
        gate.nextStage) ||
      (stage &&
        stage.gate !== "merge" &&
        gate.nextStage &&
        (finishedTickets || closableStageStint || (!active && stage.skill === null))));
  // A sequence waits because its ticket is not done, whatever the gate's own conditions say.
  const sequenceWaits = item.sequence?.state === "waiting";
  const showClose = close && !(exclusive && (blocking.length > 0 || sequenceWaits));
  if (exclusive && reply && !showClose) requests.push(reply);
  if (showClose)
    requests.push({
      kind: "close-stage",
      id: `gate-ready:${JSON.stringify([item.slug, item.stage])}`,
      gate,
    });
  if (
    active?.status === "running" &&
    !active.finishing &&
    (!active.recovery?.state || active.recovery.state === "resumed") &&
    !item.hasCloseStageProgress &&
    !item.recoveryCleanupBlocked
  ) {
    const messages = active.events.filter((event) => event.type === "developer_message");
    const sent = new Set(messages.map(({ id }) => id));
    for (const [index, message] of messages.entries()) {
      if (message.delivery !== "uncertain") continue;
      // The replies endpoint deduplicates by id. Keep retries stable across reloads,
      // even for original ids near the 200-character limit.
      const replyId = `resend:${index}:${message.id}`.slice(0, 200);
      if (!sent.has(replyId))
        requests.push({
          kind: "resend",
          id: `resend:${JSON.stringify([active.id, message.id])}`,
          replyId,
          text: message.text,
        });
    }
  }
  if (reply && !exclusive && !earlyReply) requests.push(reply);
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

  if (stage?.gate === "merge" && !close) requests.push({ kind: "ship", id: `ship:${item.slug}` });
  return requests;
}

export function additionalRequests(snapshot: ProjectSnapshot) {
  return snapshot.workItems.flatMap((workItem) => {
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
      !(
        item.workItem &&
        closeItems.has(item.workItem) &&
        (item.kind === "gate-ready" ||
          ((item.kind === "memory-proposal" || item.kind === "handoff-unresolved") &&
            closeItems.get(item.workItem)?.has(item.stintId)))
      ),
  );
}
