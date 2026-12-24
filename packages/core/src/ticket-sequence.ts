// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, type WorkflowDefinitions, type WorkflowId } from "./workflows.js";
import type { ProjectSnapshot } from "./project.js";
import type { Ticket } from "./work-items.js";
import type { StintSummary } from "./stints.js";
import type { TicketScope } from "./start-intent.js";

export const ticketStintLimit = 5;

export function ticketBranchPrefix(slug?: string) {
  return `stintwork-tickets/${slug ? `${slug}/` : ""}`;
}

// Classification only. Git writes still require an exact branch, path and owner.
export function isTicketWorktree(tree: StintSummary["worktree"], slug?: string) {
  return !!tree?.branch.startsWith(ticketBranchPrefix(slug));
}

type SelectionItem = Pick<
  ProjectSnapshot["workItems"][number],
  "github" | "stage" | "stints" | "tickets" | "stages" | "nextStart"
> & { workflow?: WorkflowId };

export function stageHistory(
  item: Pick<SelectionItem, "workflow" | "stints" | "stage" | "stages">,
  workflows: WorkflowDefinitions = builtInWorkflows,
  stage = item.stage,
) {
  const stages = workflows[item.workflow ?? "feature"]?.stages ?? [];
  const position = stages.findIndex(({ id }) => id === stage);
  const boundary = [
    item.stages?.[stages[position - 1]?.id ?? ""]?.approved,
    item.stages?.[stage ?? ""]?.reopened,
  ]
    .flatMap((record) =>
      record && typeof record === "object" && "at" in record && typeof record.at === "string"
        ? [Date.parse(record.at)]
        : [],
    )
    .filter(Number.isFinite);
  return (item.stints ?? []).filter(
    (stint) => stint.stage === stage && boundary.every((at) => Date.parse(stint.startedAt) > at),
  );
}

// Capture once, before asynchronous launch. Later scopes cannot turn status edits
// into evidence. The first stint keeps this record after the intent is replaced.
export function ticketBaseline(
  item: SelectionItem,
  stage: string,
  workflows?: WorkflowDefinitions,
) {
  if (item.github || ticketAttempts(stageHistory(item, workflows, stage), stage).size) return {};
  const initial =
    item.nextStart?.targetStage === stage ? item.nextStart.resolvedBeforeImplement : undefined;
  return {
    resolvedBeforeImplement: initial ?? item.tickets.filter((t) => t.resolved).map((t) => t.number),
  };
}

// Only tickets resolved before this Implement visit can count without a merge.
// Keep the original Markdown rows intact for the tracker view.
export function ticketsForSelection(
  item: SelectionItem,
  stage = item.stage,
  workflows?: WorkflowDefinitions,
) {
  if (item.github || !stage) return item.tickets;
  const history = stageHistory(item, workflows, stage);
  const attempts = ticketAttempts(history, stage);
  const initial =
    history.reverse().find((s) => s.resolvedBeforeImplement)?.resolvedBeforeImplement ??
    (item.nextStart?.targetStage === stage ? item.nextStart.resolvedBeforeImplement : undefined);
  return item.tickets.map((ticket) => {
    if (!ticket.resolved) return ticket;
    const attempt = attempts.get(ticket.number);
    const verified = attempt
      ? attempt.ticketMerge?.state === "verified"
      : initial
        ? initial.includes(ticket.number)
        : !attempts.size;
    return verified ? ticket : { ...ticket, resolved: false };
  });
}

export type TicketSelection =
  | { kind: "ready"; ticket: number }
  | { kind: "all-resolved" | "tracker-unavailable" }
  | { kind: "round-done"; round: number }
  | { kind: "ticket-done"; ticket: number }
  | { kind: "blocked" | "cycle" | "unknown-blocker"; tickets: number[] };

function inScope(number: number, scope?: TicketScope) {
  if (!scope || scope.kind === "all") return true;
  return scope.kind === "ticket" ? scope.ticket === number : scope.tickets.includes(number);
}

// Stint history is newest first. An earlier verified attempt cannot vouch
// for a ticket that has since been reopened and started again.
export function ticketAttempts(
  stints: readonly StintSummary[],
  stage: string,
  scope?: TicketScope,
) {
  const attempts = new Map<number, StintSummary>();
  for (const stint of stints) {
    if (
      !stint.cause?.ticketResolution &&
      stint.stage === stage &&
      stint.ticket !== null &&
      inScope(stint.ticket, scope) &&
      (stint.status === "preparation-failed" || isTicketWorktree(stint.worktree)) &&
      !attempts.has(stint.ticket)
    )
      attempts.set(stint.ticket, stint);
  }
  return attempts;
}

// Stint history is newest first. A newer attempt, even one waiting for a
// reply or merge, supersedes the pause without hiding the earlier history.
export function pausedTickets(stints: readonly StintSummary[], stage: string, scope?: TicketScope) {
  const latest = ticketAttempts(stints, stage, scope);
  for (const [number, stint] of latest) {
    if (stint.status === "running" || stint.ticketMerge) latest.delete(number);
  }
  return latest;
}

/** The entire eligible set, independent of how many stints can start at once. */
export function eligibleTickets(tickets: readonly Ticket[], scope?: TicketScope): Ticket[] {
  const resolved = new Set(
    tickets.filter((ticket) => ticket.resolved).map((ticket) => ticket.number),
  );
  return tickets
    .filter(
      (ticket) =>
        inScope(ticket.number, scope) &&
        !ticket.resolved &&
        ticket.status.toLowerCase() === "ready-for-agent" &&
        ticket.blockedBy.every((number) => resolved.has(number)) &&
        !ticket.blockers?.some((blocker) => blocker.state.toLowerCase() !== "closed"),
    )
    .sort((a, b) => a.number - b.number);
}

export function selectNextTicket(
  tickets: readonly Ticket[] | null,
  scope?: TicketScope,
): TicketSelection {
  if (!tickets) return { kind: "tracker-unavailable" };
  const byNumber = new Map(tickets.map((ticket) => [ticket.number, ticket]));
  if (scope && scope.kind !== "all") {
    const numbers = scope.kind === "round" ? scope.tickets : [scope.ticket];
    if (!numbers.length || numbers.some((number) => !byNumber.has(number)))
      return { kind: "tracker-unavailable" };
    if (numbers.every((number) => byNumber.get(number)?.resolved))
      return scope.kind === "round"
        ? { kind: "round-done", round: scope.round }
        : { kind: "ticket-done", ticket: scope.ticket };
  }
  const [ready] = eligibleTickets(tickets, scope);
  if (ready) return { kind: "ready", ticket: ready.number };
  const remaining = tickets.filter((ticket) => !ticket.resolved && inScope(ticket.number, scope));
  if (!remaining.length) return { kind: "all-resolved" };

  // Diagnose only dependencies reachable from outstanding authorized work.
  const missing = new Set<number>();
  const visited = new Set<number>();
  const stack: number[] = [];
  let cycle: number[] | undefined;
  function visit(number: number) {
    const ticket = byNumber.get(number);
    if (!ticket) {
      missing.add(number);
      return;
    }
    if (ticket.resolved) return;
    const index = stack.indexOf(number);
    if (index >= 0) {
      cycle ??= stack.slice(index);
      return;
    }
    if (visited.has(number)) return;
    visited.add(number);
    stack.push(number);
    for (const blocker of ticket.blockedBy) visit(blocker);
    stack.pop();
  }
  for (const ticket of remaining) visit(ticket.number);
  const ascending = (a: number, b: number) => a - b;
  if (missing.size) return { kind: "unknown-blocker", tickets: [...missing].sort(ascending) };
  if (cycle) return { kind: "cycle", tickets: cycle.sort(ascending) };
  const blockers = new Set(
    remaining.flatMap((ticket) =>
      ticket.blockedBy.filter((number) => !byNumber.get(number)?.resolved),
    ),
  );
  return {
    kind: "blocked",
    tickets: (blockers.size ? [...blockers] : remaining.map((ticket) => ticket.number)).sort(
      ascending,
    ),
  };
}
