// SPDX-License-Identifier: Apache-2.0

import {
  gateReadiness,
  gateStints,
  pendingStintPermissions,
  permissionPlanDetails,
  pendingStintQuestions,
  type AttentionItem,
  type ProjectSnapshot,
  type WorkflowDefinitions,
} from "@stintwork/core";
import type { BoardWorkItem } from "../../WorkItemCard";

type Permission = ReturnType<typeof pendingStintPermissions>[number];
type Gate = ReturnType<typeof gateReadiness>;
export type DeveloperRequest =
  | { kind: "permission"; id: string; request: Permission }
  | { kind: "question"; id: string; request: ReturnType<typeof pendingStintQuestions>[number] }
  | { kind: "reply"; id: string; excerpt: string; rowId: string | null }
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
  const active = item.activeStint;
  const pendingPermissions = active ? pendingStintPermissions(active) : [];
  const permissions = pendingPermissions.filter(
    (request) => permissionPlanDetails(request.details) !== undefined,
  );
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
  requests.push(...permissions.map(permissionRequest));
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
      return position(a) - position(b);
    });

  const proposals =
    item.memoryProposals ??
    attentionItems.filter(
      (entry): entry is Extract<AttentionItem, { kind: "memory-proposal" }> =>
        entry.kind === "memory-proposal" && entry.workItem === item.slug,
    );
  const gate = gateReadiness(item, workflows);
  const stage = workflows[item.workflow].stages.find((entry) => entry.id === item.stage);
  if (
    active?.status === "running" &&
    active.stage === item.stage &&
    active.waiting &&
    !active.finishing &&
    requests.length === 0 &&
    pendingPermissions.length === 0 &&
    unmetStageConditions(gate).length > 0
  ) {
    requests.push({ kind: "reply", id: `reply:${active.id}`, excerpt: "", rowId: null });
  }
  const stageStint =
    active && active.stage === item.stage && active.ticket === null ? active : gate.stageStint;
  const stageStints = gateStints(item, workflows);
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
      stageStint.status === "stopped");
  const close =
    !!item.stage &&
    (item.hasCloseStageProgress ||
      (requests.some((request) => request.kind === "reply") &&
        stage?.gate !== "merge" &&
        gate.nextStage) ||
      (!item.merged &&
        stage &&
        stage.gate !== "merge" &&
        gate.nextStage &&
        (finishedTickets || closableStageStint || (!active && stage.skill === null))));
  if (close)
    requests.push({
      kind: "close-stage",
      id: `gate-ready:${JSON.stringify([item.slug, item.stage])}`,
      gate,
    });
  else
    requests.push(
      ...proposals.map((proposal) => ({
        kind: "memory-proposal" as const,
        id: proposal.id,
        proposal,
      })),
    );

  return requests;
}

export function additionalRequests(snapshot: ProjectSnapshot) {
  return snapshot.workItems.flatMap((workItem) => {
    const active = workItem.activeStint;
    const reply: DeveloperRequest[] =
      active?.status === "running" && active.waiting && !active.finishing
        ? [{ kind: "reply", id: `reply:${active.id}`, excerpt: "", rowId: null }]
        : [];
    const workflow = snapshot.workflows[workItem.workflow];
    const position = workflow?.stages.findIndex((stage) => stage.id === workItem.stage) ?? -1;
    const stage = workflow?.stages[position];
    const previous = workflow?.stages[position - 1];
    const start: DeveloperRequest[] =
      !active &&
      !workItem.merged &&
      stage?.skill &&
      previous &&
      workItem.stages[previous.id]?.approved &&
      !workItem.stints.some(
        (stint) => stint.stage === stage.id && stint.status !== "preparation-failed",
      )
        ? [{ kind: "start-stage", id: `start-stage:${workItem.slug}`, stage: stage.id }]
        : [];
    return [
      ...reply,
      ...developerRequests(workItem, snapshot.workflows, snapshot.attentionItems).filter(
        (request) => request.kind !== "reply",
      ),
      ...start,
    ]
      .filter(
        (
          request,
        ): request is Extract<
          DeveloperRequest,
          { kind: "reply" | "question" | "close-stage" | "start-stage" }
        > =>
          request.kind === "reply" ||
          request.kind === "question" ||
          request.kind === "close-stage" ||
          request.kind === "start-stage",
      )
      .map((request) => ({ workItem, request }));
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
        (item.ticket === null ||
          (!!item.stintId && closeItems.get(item.workItem)?.has(item.stintId))) &&
        ["memory-proposal", "gate-ready", "handoff-unresolved"].includes(item.kind)
      ),
  );
}
