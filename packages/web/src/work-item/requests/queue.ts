// SPDX-License-Identifier: Apache-2.0

import {
  gateReadiness,
  pendingStintPermissions,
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
  | { kind: "close-stage"; id: string; gate: Gate }
  | {
      kind: "memory-proposal";
      id: string;
      proposal: NonNullable<BoardWorkItem["memoryProposals"]>[number];
    };

export function developerRequests(
  item: BoardWorkItem,
  workflows: WorkflowDefinitions,
  attentionItems: readonly AttentionItem[] = [],
  hasProgress = false,
): DeveloperRequest[] {
  const active = item.activeStint;
  const permissions = active ? pendingStintPermissions(active) : [];
  const permissionRequest = (request: Permission): DeveloperRequest => ({
    kind: "permission",
    id: `permission:${JSON.stringify([active?.id, request.logicalRequestId ?? request.requestId])}`,
    request,
  });
  const requests: DeveloperRequest[] = permissions
    .filter((request) => request.kind !== "switch_mode")
    .map(permissionRequest);
  if (active)
    requests.push(
      ...pendingStintQuestions(active).map((request) => ({
        kind: "question" as const,
        id: `question:${JSON.stringify([active.id, request.requestId])}`,
        request,
      })),
    );
  requests.push(
    ...permissions.filter((request) => request.kind === "switch_mode").map(permissionRequest),
  );
  if (active?.status === "running" && active.waiting && !active.finishing) {
    const last = [...active.events].reverse().find((event) => event.type === "message");
    requests.push({
      kind: "reply",
      id: `reply:${active.id}`,
      excerpt: last?.type === "message" ? last.text.slice(0, 240) : "",
      rowId: last?.type === "message" ? last.id : null,
    });
  }

  const proposals =
    item.memoryProposals ??
    attentionItems.filter(
      (entry): entry is Extract<AttentionItem, { kind: "memory-proposal" }> =>
        entry.kind === "memory-proposal" && entry.workItem === item.slug,
    );
  const gate = gateReadiness(item, workflows);
  const stage = workflows[item.workflow].stages.find((entry) => entry.id === item.stage);
  const stageStint =
    active && active.stage === item.stage && active.ticket === null ? active : gate.stageStint;
  const close =
    !!item.stage &&
    (hasProgress ||
      (!item.merged &&
        stage &&
        stage.gate !== "merge" &&
        stage.gate !== "evidence" &&
        gate.nextStage &&
        stageStint &&
        stageStint.ticket === null &&
        ((stageStint.status === "running" && !!active && (active.waiting || active.finishing)) ||
          stageStint.status === "finished" ||
          stageStint.status === "stopped")));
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

export function additionalRequests(
  snapshot: ProjectSnapshot,
  progressSlugs: ReadonlySet<string> = new Set(),
) {
  return snapshot.workItems.flatMap((workItem) =>
    developerRequests(
      workItem,
      snapshot.workflows,
      snapshot.attentionItems,
      progressSlugs.has(workItem.slug),
    )
      .filter(
        (
          request,
        ): request is Extract<DeveloperRequest, { kind: "reply" | "question" | "close-stage" }> =>
          request.kind === "reply" || request.kind === "question" || request.kind === "close-stage",
      )
      .map((request) => ({ workItem, request })),
  );
}

export function conversationAttentionItems(
  snapshot: ProjectSnapshot,
  progressSlugs: ReadonlySet<string> = new Set(),
) {
  const closeItems = new Set(
    additionalRequests(snapshot, progressSlugs)
      .filter(({ request }) => request.kind === "close-stage")
      .map(({ workItem }) => workItem.slug),
  );
  return snapshot.attentionItems.filter(
    (item) =>
      !(
        item.workItem &&
        closeItems.has(item.workItem) &&
        item.ticket === null &&
        ["memory-proposal", "gate-ready", "handoff-unresolved"].includes(item.kind)
      ),
  );
}
