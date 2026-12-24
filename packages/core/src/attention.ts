// SPDX-License-Identifier: Apache-2.0
import { pendingStintPermissions } from "./stint-permissions.js";
import { isTicketWorktree } from "./ticket-sequence.js";
import { riskyPathAccepted } from "./review-evidence.js";
import type { ProjectSnapshot } from "./project.js";
import { activeStints, type CheckpointWarning, type StintEvent } from "./stints.js";
import { hasUnresolvedHandoff } from "./developer-notes.js";
import { builtInWorkflows, type StageId, type WorkflowDefinitions } from "./workflows.js";
import {
  approvalReopenState,
  deriveGateAttentionItems,
  deriveStaleApprovalAttentionItems,
} from "./gates.js";
import type { MemoryProposalAttentionItem } from "./memory-proposals.js";

export type AttentionItemSource = {
  id: string;
  workItem: string | null;
  ticket: number | null;
  stintId: string | null;
  agent: string | null;
  title: string;
  details: string;
  raisedAt: string;
};

export type PermissionAttentionItem = AttentionItemSource & {
  kind: "permission";
  workItem: string;
  stintId: string;
  agent: string;
  requestId: string;
  attemptId?: string;
  binding?: "live" | "reconnecting";
  answering?: boolean;
  options: Extract<StintEvent, { type: "permission_request" }>["options"];
};

export type LoginRequiredAttentionItem = AttentionItemSource & {
  kind: "login-required";
  agent: string;
  workItem: null;
  ticket: null;
  stintId: null;
  loginCommand: string;
};

export type HandoffUnresolvedAttentionItem = AttentionItemSource & {
  kind: "handoff-unresolved";
  workItem: string;
  stintId: string;
  agent: string;
};

export type CheckpointWarningAttentionItem = AttentionItemSource & {
  kind: "checkpoint-warning";
  workItem: string;
  stintId: string;
  agent: string;
  warnings: CheckpointWarning[];
};

export type GateAttentionItem = AttentionItemSource & {
  kind: "gate-ready";
  workItem: string;
  stage: StageId;
};
export type StaleApprovalAttentionItem = AttentionItemSource & {
  kind: "approval-stale";
  workItem: string;
  stage: StageId;
  ticket: null;
  stintId: null;
  agent: null;
};
export type AttentionItem =
  | PermissionAttentionItem
  | HandoffUnresolvedAttentionItem
  | CheckpointWarningAttentionItem
  | GateAttentionItem
  | StaleApprovalAttentionItem
  | MemoryProposalAttentionItem
  | LoginRequiredAttentionItem;

export function deriveAttentionItems(
  snapshot: Pick<ProjectSnapshot, "workItems"> &
    Partial<Pick<ProjectSnapshot, "agents" | "workflows">>,
): AttentionItem[] {
  const workflows: WorkflowDefinitions = snapshot.workflows ?? builtInWorkflows;
  const workItemAttention = snapshot.workItems.flatMap<AttentionItem>((item) => {
    if (item.merged) return [];
    const handoffs: HandoffUnresolvedAttentionItem[] = item.stints
      .filter(
        (stint) =>
          stint.status !== "running" &&
          !stint.handoffAnswer &&
          !item.reviewDecisions?.some(
            (decision) =>
              decision.kind === "handoff-unresolved" &&
              decision.id === stint.id &&
              decision.status === "resolved",
          ) &&
          stint.handoff &&
          hasUnresolvedHandoff(stint.handoff.unresolved) &&
          !(() => {
            const stage = item.stages[stint.stage];
            const approval = stage?.approved;
            if (
              !approval ||
              typeof approval !== "object" ||
              !("at" in approval) ||
              typeof approval.at !== "string"
            )
              return false;
            const at = Date.parse(approval.at);
            return (
              at > Date.parse(stint.endedAt ?? stint.startedAt) &&
              approvalReopenState(item.stages, workflows[item.workflow].stages, stint.stage) ===
                "current" &&
              (!("state" in approval) || approval.state === "current") &&
              (item.github
                ? ("remoteState" in approval && approval.remoteState === "current") ||
                  ("remoteState" in approval &&
                    approval.remoteState === "unknown" &&
                    "handoffRemoteState" in approval &&
                    approval.handoffRemoteState === "current")
                : !("remoteState" in approval) || approval.remoteState === "current")
            );
          })(),
      )
      .map((stint) => ({
        kind: "handoff-unresolved",
        id: `handoff-unresolved:${stint.id}`,
        workItem: item.slug,
        ticket: stint.ticket,
        stintId: stint.id,
        agent: stint.agent,
        title: "Unresolved handoff",
        details: stint.handoff?.unresolved ?? "",
        raisedAt: stint.endedAt ?? stint.startedAt,
      }));

    const latestEnded = item.stints.find(
      (entry) => entry.status !== "running" && entry.status !== "preparation-failed",
    );
    // Only name a stint if it accounts for every warning on the card.
    const sources = new Set<typeof latestEnded>();
    if (item.riskyPaths === undefined || latestEnded?.checkpointWarnings?.some((w) => w.excluded))
      sources.add(latestEnded);
    const warnings: CheckpointWarning[] = [
      ...(latestEnded?.checkpointWarnings?.filter((warning) => warning.excluded) ?? []),
      ...(item.riskyPaths === undefined
        ? (latestEnded?.checkpointWarnings?.filter((warning) => !warning.excluded) ?? [])
        : item.riskyPaths
            .filter((risk) => !riskyPathAccepted(risk, item.reviewDecisions))
            .map((risk): CheckpointWarning => {
              const commits = [
                ...new Set(
                  item.stints.flatMap(
                    (stint) =>
                      stint.checkpointWarnings?.flatMap((warning) => {
                        if (
                          warning.excluded ||
                          warning.path !== risk.path ||
                          !item.riskyPathCommits?.[risk.path] ||
                          !warning.commits.includes(item.riskyPathCommits[risk.path]!)
                        )
                          return [];
                        if (warning.commits.length) {
                          const landed =
                            !isTicketWorktree(stint.worktree) ||
                            stint.ticketMerge?.state === "verified";
                          sources.add(landed ? stint : undefined);
                        }
                        return warning.commits;
                      }) ?? [],
                  ),
                ),
              ];
              if (!commits.length) sources.add(undefined);
              return {
                path: risk.path,
                reasons: risk.reasons,
                excluded: false,
                committed: true,
                commits: commits.length ? commits : [item.headCommit as string],
              };
            })),
    ];
    const source = sources.size === 1 ? sources.values().next().value : undefined;
    const checkpoints: CheckpointWarningAttentionItem[] = warnings.length
      ? [
          {
            kind: "checkpoint-warning",
            id: `checkpoint-warning:${source?.id ?? item.slug}`,
            workItem: item.slug,
            ticket: source?.ticket ?? null,
            stintId: source?.id ?? `branch:${item.slug}`,
            agent: source?.agent ?? "Developer",
            title: warnings.some((warning) => !warning.excluded)
              ? "Risky files committed on the branch"
              : "Risky files excluded from checkpoint",
            details: warnings.some((warning) => !warning.excluded)
              ? "Remove these files in a follow-up commit and add them to .gitignore, or deliberately Accept each path with a reason in Review. Risky files block shipping. Rotate real secrets and clean Git history before publishing."
              : "Remove these files or deliberately ignore them, then start another stint. Checks and Merge locally require a clean worktree.",
            raisedAt: source?.endedAt ?? source?.startedAt ?? "1970-01-01T00:00:00.000Z",
            warnings,
          },
        ]
      : [];
    const proposals = item.memoryProposals ?? [];

    return [
      ...handoffs,
      ...checkpoints,
      ...proposals,
      ...activeStints(item).flatMap((stint) =>
        pendingStintPermissions(stint).map(
          (request): PermissionAttentionItem => ({
            kind: "permission",
            id: `permission:${JSON.stringify([stint.id, request.logicalRequestId ?? request.requestId])}`,
            workItem: item.slug,
            ticket: stint.ticket,
            stintId: stint.id,
            agent: stint.agent,
            requestId: request.requestId,
            ...(request.attemptId ? { attemptId: request.attemptId } : {}),
            ...(request.binding ? { binding: request.binding } : {}),
            ...(request.answering ? { answering: true } : {}),
            title: request.title ?? "Permission requested",
            details: request.details ?? request.title ?? request.toolCallId,
            raisedAt: request.raisedAt ?? stint.startedAt,
            options: request.options,
          }),
        ),
      ),
    ];
  });
  const logins: LoginRequiredAttentionItem[] = (snapshot.agents ?? [])
    .filter(
      (agent) =>
        agent.availability?.available === false && agent.availability.kind === "login-required",
    )
    .map((agent) => ({
      kind: "login-required",
      id: `login-required:${JSON.stringify(agent.id)}`,
      agent: agent.id,
      workItem: null,
      ticket: null,
      stintId: null,
      title: `${agent.displayName} needs a login`,
      details:
        agent.availability?.reason?.text ??
        `Sign in with ${agent.capabilities.authenticationRequired.loginCommand}.`,
      raisedAt: agent.availability?.checkedAt ?? "1970-01-01T00:00:00.000Z",
      loginCommand: agent.capabilities.authenticationRequired.loginCommand,
    }));
  return [
    ...workItemAttention,
    ...deriveGateAttentionItems(snapshot),
    ...deriveStaleApprovalAttentionItems(snapshot),
    ...logins,
  ].sort(
    (first, second) =>
      first.raisedAt.localeCompare(second.raisedAt) || first.id.localeCompare(second.id),
  );
}
