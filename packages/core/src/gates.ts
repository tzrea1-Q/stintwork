// SPDX-License-Identifier: Apache-2.0

import { parseDocument } from "yaml";
import type { GateAttentionItem, StaleApprovalAttentionItem } from "./attention.js";
import { type CoreText, CoreTextError, coreText } from "./core-text.js";
import { hasUnresolvedHandoff } from "./developer-notes.js";
import { type GateCondition, outputGateConditions } from "./gate-output.js";
import type { ProjectSnapshot } from "./project.js";
import { reviewGateConditions } from "./review-evidence.js";
import type { StagedWorkItem } from "./stages.js";
import { ticketAttempts } from "./ticket-sequence.js";
import {
  builtInWorkflows,
  type StageId,
  type WorkflowDefinitions,
  type WorkflowStage,
} from "./workflows.js";

export type GateRecord = {
  by: string;
  at: string;
  commit: string;
  ticketCounts?: { total: number; resolved: number };
  unresolvedConfirmed?: true;
  failedChecks?: { reason: string; checks: { name: string; commit: string }[] };
  remote?: { version: 1 | 2 | 3; parentId: string; digest: string };
};
export type GateWorkItem = ProjectSnapshot["workItems"][number];

function stageHistory(item: GateWorkItem, workflows: WorkflowDefinitions) {
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex(({ id }) => id === item.stage);
  const boundary = [
    item.stages[stages[position - 1]?.id ?? ""]?.approved,
    item.stages[item.stage ?? ""]?.reopened,
  ]
    .flatMap((record) =>
      record && typeof record === "object" && "at" in record && typeof record.at === "string"
        ? [Date.parse(record.at)]
        : [],
    )
    .filter(Number.isFinite);
  return item.stints.filter(
    (stint) =>
      stint.stage === item.stage && boundary.every((at) => Date.parse(stint.startedAt) > at),
  );
}

export function gateStints(item: GateWorkItem, workflows: WorkflowDefinitions = builtInWorkflows) {
  return stageHistory(item, workflows)
    .filter((stint) => stint.status !== "preparation-failed")
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}

export function gateUnresolvedItems(
  item: GateWorkItem,
  workflows: WorkflowDefinitions = builtInWorkflows,
  stints = gateStints(item, workflows),
) {
  return stints.flatMap((stint) =>
    stint.handoff?.unresolved &&
    !stint.handoffAnswer &&
    !item.reviewDecisions?.some(
      (entry) =>
        entry.kind === "handoff-unresolved" && entry.id === stint.id && entry.status === "resolved",
    ) &&
    hasUnresolvedHandoff(stint.handoff.unresolved)
      ? [{ stintId: stint.id, unresolved: stint.handoff.unresolved }]
      : [],
  );
}

export function approvalReopenState(
  records: GateWorkItem["stages"],
  stages: readonly WorkflowStage[],
  stage: string,
): "current" | "stale" | "unknown" {
  const position = stages.findIndex(({ id }) => id === stage);
  if (position < 0) return "unknown";
  const reopens = stages.slice(0, position + 1).flatMap(({ id }) => {
    const reopened = records[id]?.reopened;
    if (!reopened) return [];
    return [
      typeof reopened === "object" && "at" in reopened && typeof reopened.at === "string"
        ? Date.parse(reopened.at)
        : NaN,
    ];
  });
  if (!reopens.length) return "current";
  const approval = records[stage]?.approved;
  const at =
    approval && typeof approval === "object" && "at" in approval && typeof approval.at === "string"
      ? Date.parse(approval.at)
      : NaN;
  const latestReopen = Math.max(...reopens);
  if (!Number.isFinite(at) || !Number.isFinite(latestReopen)) return "unknown";
  return at <= latestReopen ? "stale" : "current";
}

export function githubGateIncludesTickets(
  stages: readonly WorkflowStage[],
  stage: string,
): boolean {
  const tickets = stages.findIndex((entry) => entry.gate === "tickets");
  return tickets === -1 || stages.findIndex((entry) => entry.id === stage) >= tickets;
}

// Only the latest attempt can supply a ticket result. All attempts, including
// resolution stints, still contribute decisions through gateStints.
export function implementTicketGate(item: GateWorkItem, workflows: WorkflowDefinitions) {
  const stage = workflows[item.workflow].stages.find(({ id }) => id === item.stage);
  if (item.github || stage?.column !== "implement" || stage.gate !== "manual") return;
  const history = stageHistory(item, workflows);
  const attempts = ticketAttempts(history, stage.id);
  if (!attempts.size && !history.some((s) => s.ticketMerge || s.cause?.ticketResolution)) return;
  const results = [...attempts.values()];
  const source = results.find((s) => s.ticketMerge?.state === "verified");
  const running =
    item.activeStint ||
    item.additionalActiveStints?.length ||
    item.stints.some((s) => s.status === "running");
  const unresolved = item.tickets.some((ticket) => !ticket.resolved);
  const unverified = results.find(
    (s) =>
      s.status !== "finished" ||
      s.ticketMerge?.state !== "verified" ||
      !s.checkpointCommit ||
      !s.handoff ||
      !item.tickets.some((ticket) => ticket.number === s.ticket),
  );
  let blocker: CoreText | undefined;
  if (running) blocker = coreText({ code: "gate.running" });
  else if (item.conflictMerge) blocker = coreText({ code: "ship.mergeInProgress" });
  else if (item.stints.some((s) => s.ticketMerge && s.ticketMerge.state !== "verified"))
    blocker = coreText({ code: "gate.ticketEvidence" });
  else if (unresolved) blocker = coreText({ code: "gate.ticketsUnresolved" });
  else if (
    !source ||
    unverified ||
    item.ticketEvidenceMissing ||
    item.outputWarnings?.some(({ path }) => path.startsWith(`.scratch/${item.slug}/issues/`))
  )
    blocker = coreText({ code: "gate.ticketEvidence" });
  return { source, blocker, attempts };
}

export function gateReadiness(
  item: GateWorkItem,
  workflows: WorkflowDefinitions = builtInWorkflows,
) {
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex(({ id }) => id === item.stage);
  const nextStage = stages[position + 1]?.id;
  const tickets = implementTicketGate(item, workflows);
  const stageStint =
    tickets?.source ??
    item.stints.find(
      (stint) => stint.stage === item.stage && stint.status !== "preparation-failed",
    );
  const ticketsResolved = tickets
    ? !tickets.blocker
    : item.tickets.every(({ resolved }) => resolved) &&
      !item.stints.some((stint) => stint.ticketMerge && stint.ticketMerge.state !== "verified");
  let reason: CoreText | null = null;
  if (item.merged) reason = coreText({ code: "workItem.shipped" });
  else if (item.gateWriteActive) reason = coreText({ code: "gate.activeWrite" });
  else if (position < 0 || !nextStage || stages[position].gate === "merge")
    reason = coreText({ code: "gate.noApproval" });
  else if (
    item.github &&
    (item.github.stale || (!item.github.complete && !item.github.dependenciesUnknown))
  )
    reason = coreText({ code: "gate.detailUnavailable" });
  else if (item.github?.dependenciesUnknown && githubGateIncludesTickets(stages, item.stage ?? ""))
    reason = { text: (item.outputWarnings ?? []).map(({ message }) => message).join(" ") };
  else if (item.github && !item.github.reviewDigest)
    reason = coreText({ code: "gate.detailUnavailable" });
  else if (
    item.github &&
    stages.slice(0, position).some(({ id }) => {
      const approval = item.stages[id]?.approved;
      return (
        !approval ||
        typeof approval !== "object" ||
        !("remoteState" in approval) ||
        approval.remoteState !== "current"
      );
    })
  )
    reason = coreText({ code: "gate.evidenceChanged" });
  else if (item.activeStint || item.stints.some(({ status }) => status === "running"))
    reason = coreText({ code: "gate.running" });
  else if (
    stages[position].column === "implement" &&
    stages[position].gate === "manual" &&
    (tickets || item.tickets.length > 0 || !stages[position].skill)
  ) {
    if (!ticketsResolved) reason = tickets?.blocker ?? coreText({ code: "gate.ticketsUnresolved" });
  } else {
    const evidenceAfter = [
      item.stages[item.stage ?? ""]?.reopened,
      item.stages[stages[position - 1]?.id ?? ""]?.approved,
    ]
      .flatMap((record) =>
        record && typeof record === "object" && "at" in record && typeof record.at === "string"
          ? [Date.parse(record.at)]
          : [],
      )
      .filter(Number.isFinite);
    if (
      stageStint?.status !== "finished" &&
      !(
        stages[position].gate !== "evidence" &&
        stageStint?.status === "stopped" &&
        stageStint.checkpointCommit
      )
    )
      reason = coreText({ code: "gate.stintUnfinished" });
    else if (
      evidenceAfter.some((at) => !stageStint.endedAt || Date.parse(stageStint.endedAt) <= at)
    )
      reason =
        stages[position].gate === "evidence"
          ? coreText({ code: "gate.reviewRestart" })
          : coreText({ code: "gate.stintUnfinished" });
    else if (stages[position].gate !== "evidence" && !stageStint.handoff)
      reason = coreText({ code: "gate.handoffMissing" });
  }
  const stage = stages[position];
  const conditions: (GateCondition | (Omit<GateCondition, "id"> & { id: "ticket-resolution" }))[] =
    stage?.gate === "evidence"
      ? reviewGateConditions(item, reason, item.stage)
      : stage && stage.gate !== "merge"
        ? outputGateConditions(item, stage)
        : [];
  if (
    stage?.column === "implement" &&
    stage.gate === "manual" &&
    (tickets || item.tickets.length > 0 || !stage.skill)
  )
    conditions.push({
      id: "ticket-resolution",
      label: coreText({
        code:
          tickets?.blocker?.code === "gate.running" ? "gate.ticketStints" : "gate.ticketResolution",
      }),
      ready: ticketsResolved,
      action: tickets?.blocker ?? coreText({ code: "gate.ticketsUnresolved" }),
    });
  reason ??= conditions.find((condition) => !condition.ready)?.action ?? null;
  return {
    ready: reason === null,
    reason,
    nextStage,
    stageStint: stageStint ?? null,
    conditions,
  };
}

export function deriveGateAttentionItems(
  snapshot: Pick<ProjectSnapshot, "workItems"> & Partial<Pick<ProjectSnapshot, "workflows">>,
) {
  return snapshot.workItems.flatMap((item): GateAttentionItem[] => {
    const workflows: WorkflowDefinitions = snapshot.workflows ?? builtInWorkflows;
    const gate = gateReadiness(item, workflows);
    if (!gate.ready || !item.stage) return [];
    const stint = gate.stageStint ?? item.stints[0];
    const name = workflows[item.workflow].stages.find(({ id }) => id === item.stage)?.name;
    return [
      {
        kind: "gate-ready",
        id: `gate-ready:${JSON.stringify([item.slug, item.stage])}`,
        workItem: item.slug,
        stage: item.stage,
        ticket: null,
        stintId: stint?.id ?? null,
        agent: stint?.agent ?? null,
        title: `${name} ready to approve`,
        details: "Review the gate evidence and approve to advance the stage.",
        raisedAt: stint?.endedAt ?? stint?.startedAt ?? "1970-01-01T00:00:00.000Z",
      },
    ];
  });
}

export function deriveStaleApprovalAttentionItems(
  snapshot: Pick<ProjectSnapshot, "workItems"> & Partial<Pick<ProjectSnapshot, "workflows">>,
): StaleApprovalAttentionItem[] {
  const workflows: WorkflowDefinitions = snapshot.workflows ?? builtInWorkflows;
  return snapshot.workItems.flatMap((item) => {
    if (item.merged || item.github) return [];
    const stages = workflows[item.workflow].stages;
    const position = stages.findIndex(({ id }) => id === item.stage);
    if (position < 0) return [];
    return stages.slice(0, position).flatMap(({ id, name }) => {
      const approval = item.stages[id]?.approved;
      if (
        !approval ||
        typeof approval !== "object" ||
        !("state" in approval) ||
        approval.state !== "stale" ||
        !("stateReason" in approval) ||
        approval.stateReason !== "head-changed"
      )
        return [];
      const at = "at" in approval && typeof approval.at === "string" ? approval.at : "";
      const commit =
        "commit" in approval && typeof approval.commit === "string" ? approval.commit : "";
      return [
        {
          kind: "approval-stale" as const,
          id: `approval-stale:${JSON.stringify([item.slug, id, at, commit])}`,
          workItem: item.slug,
          stage: id,
          ticket: null,
          stintId: null,
          agent: null,
          title: `${name} approval is stale`,
          details: `HEAD changed while the approval was recorded. Reopen ${name} to review the newer commits.`,
          raisedAt: Number.isFinite(Date.parse(at)) ? at : "1970-01-01T00:00:00.000Z",
        },
      ];
    });
  });
}

export function workflowGate(
  text: string | undefined,
  item: Pick<StagedWorkItem, "workflow" | "stage"> & {
    tickets?: Pick<StagedWorkItem["tickets"][number], "number" | "resolved">[];
  },
  stage: StageId,
  action: "approve" | "reopen",
  record: GateRecord,
  workflows: WorkflowDefinitions = builtInWorkflows,
): string {
  const document = parseDocument(text ?? "");
  if (document.errors.length || document.warnings.length)
    throw new CoreTextError({ code: "gate.validWorkflowRequired" });
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex(({ id }) => id === stage);
  const nextStage = stages[position + 1]?.id;
  if (position < 0 || (action === "approve" && (item.stage !== stage || !nextStage)))
    throw new CoreTextError({ code: "gate.noCurrentApproval" });
  if (document.get("workflow") !== item.workflow) document.set("workflow", item.workflow);
  document.set("stage", action === "approve" ? nextStage : stage);
  const field = action === "approve" ? "approved" : "reopened";
  const path = ["stages", stage, field];
  const previous = document.getIn(path, true);
  if (previous) {
    const prior = ["stages", stage, "superseded"];
    if (!document.hasIn(prior)) document.setIn(prior, document.createNode([]));
    document.addIn(prior, { [field]: previous });
  }
  const current = stages[position];
  if (
    action === "approve" &&
    item.tickets?.length &&
    (current.gate === "tickets" || current.column === "implement")
  ) {
    const tickets = new Map(item.tickets.map(({ number, resolved }) => [number, resolved]));
    record = {
      ...record,
      ticketCounts: {
        total: tickets.size,
        resolved: [...tickets.values()].filter(Boolean).length,
      },
    };
  }
  document.setIn(path, record);
  return document.toString();
}
