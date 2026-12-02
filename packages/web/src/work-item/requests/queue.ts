// SPDX-License-Identifier: Apache-2.0

import {
  gateReadiness,
  pendingStintPermissions,
  pendingStintQuestions,
  stageUnresolvedHandoff,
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
  | { kind: "finish"; id: string }
  | {
      kind: "memory-proposal";
      id: string;
      proposal: NonNullable<BoardWorkItem["memoryProposals"]>[number];
    }
  | { kind: "gate"; id: string; gate: Gate; unresolved: string | undefined };

export function developerRequests(
  item: BoardWorkItem,
  workflows: WorkflowDefinitions,
  attentionItems: readonly AttentionItem[] = [],
): DeveloperRequest[] {
  const active = item.activeStint;
  const permissions = active ? pendingStintPermissions(active) : [];
  const requests: DeveloperRequest[] = permissions.map((request) => ({
    kind: "permission",
    id: `permission:${JSON.stringify([active?.id, request.logicalRequestId ?? request.requestId])}`,
    request,
  }));
  if (active)
    requests.push(
      ...pendingStintQuestions(active).map((request) => ({
        kind: "question" as const,
        id: `question:${JSON.stringify([active.id, request.requestId])}`,
        request,
      })),
    );
  if (active?.status === "running" && active.waiting && !active.finishing) {
    const last = [...active.events].reverse().find((event) => event.type === "message");
    requests.push({
      kind: "reply",
      id: `reply:${active.id}`,
      excerpt: last?.type === "message" ? last.text.slice(0, 240) : "",
      rowId: last?.type === "message" ? last.id : null,
    });
    if (
      !active.events.some(
        (event) => event.type === "developer_message" && event.delivery === "queued",
      )
    )
      requests.push({ kind: "finish", id: `finish:${active.id}` });
  }
  const proposals =
    item.memoryProposals ??
    attentionItems.filter(
      (entry): entry is Extract<AttentionItem, { kind: "memory-proposal" }> =>
        entry.kind === "memory-proposal" && entry.workItem === item.slug,
    );
  requests.push(
    ...proposals.map((proposal) => ({
      kind: "memory-proposal" as const,
      id: proposal.id,
      proposal,
    })),
  );
  const gate = gateReadiness(item, workflows);
  if (
    !item.merged &&
    !active &&
    item.stage &&
    gate.nextStage &&
    gate.stageStint?.status === "finished"
  ) {
    requests.push({
      kind: "gate",
      id: `gate-ready:${JSON.stringify([item.slug, item.stage])}`,
      gate,
      unresolved: stageUnresolvedHandoff(item, item.stage),
    });
  }
  return requests;
}

export function additionalRequests(snapshot: ProjectSnapshot) {
  return snapshot.workItems.flatMap((workItem) =>
    developerRequests(workItem, snapshot.workflows, snapshot.attentionItems)
      .filter(
        (request): request is Extract<DeveloperRequest, { kind: "reply" | "question" }> =>
          request.kind === "reply" || request.kind === "question",
      )
      .map((request) => ({ workItem, request })),
  );
}
