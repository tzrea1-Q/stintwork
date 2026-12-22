// SPDX-License-Identifier: Apache-2.0
import type { Ticket } from "./work-items.js";
import type { TicketScope } from "./start-intent.js";

export const ticketStintLimit = 5;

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
