// SPDX-License-Identifier: Apache-2.0
import { orderTickets, type Ticket, type Warning } from "./work-items.js";
import type { TicketScope } from "./start-intent.js";

export type TicketSelection =
  | { kind: "ready"; ticket: number }
  | { kind: "all-resolved" | "tracker-unavailable" }
  | { kind: "round-done"; round: number }
  | { kind: "ticket-done"; ticket: number }
  | { kind: "blocked" | "cycle" | "unknown-blocker"; tickets: number[] };

export function selectNextTicket(
  tickets: readonly Ticket[] | null,
  scope?: TicketScope,
): TicketSelection {
  if (!tickets) return { kind: "tracker-unavailable" };
  if (scope && scope.kind !== "all") {
    const numbers = scope.kind === "round" ? scope.tickets : [scope.ticket];
    if (
      !numbers.length ||
      numbers.some((number) => !tickets.some((ticket) => ticket.number === number))
    )
      return { kind: "tracker-unavailable" };
    if (
      numbers.every((number) =>
        tickets.some((ticket) => ticket.number === number && ticket.resolved),
      )
    )
      return scope.kind === "round"
        ? { kind: "round-done", round: scope.round }
        : { kind: "ticket-done", ticket: scope.ticket };
  }
  const warnings: Warning[] = [];
  const ordered = orderTickets(
    tickets.map((ticket) => ({ ...ticket })),
    warnings,
  );
  const byNumber = new Map(ordered.map((ticket) => [ticket.number, ticket]));
  const ready = ordered
    .filter(
      (ticket) =>
        !ticket.resolved &&
        (!scope ||
          scope.kind === "all" ||
          (scope.kind === "round"
            ? scope.tickets.includes(ticket.number)
            : scope.ticket === ticket.number)) &&
        ticket.status.toLowerCase() === "ready-for-agent" &&
        ticket.blockedBy.every((number) => byNumber.get(number)?.resolved) &&
        !ticket.blockers?.some((blocker) => blocker.state.toLowerCase() !== "closed"),
    )
    .sort((a, b) => a.number - b.number)[0];
  if (ready) return { kind: "ready", ticket: ready.number };
  if (ordered.every((ticket) => ticket.resolved)) return { kind: "all-resolved" };
  const unknown = [
    ...new Set(
      ordered
        .filter((ticket) => !ticket.resolved)
        .flatMap((ticket) => ticket.blockedBy.filter((number) => !byNumber.has(number))),
    ),
  ].sort((a, b) => a - b);
  if (unknown.length) return { kind: "unknown-blocker", tickets: unknown };
  if (warnings.some((warning) => warning.message.startsWith("Dependency cycle"))) {
    const visited = new Set<number>();
    const stack: number[] = [];
    let cycle: number[] | undefined;
    function visit(number: number) {
      const index = stack.indexOf(number);
      if (index >= 0) {
        cycle ??= stack.slice(index);
        return;
      }
      if (visited.has(number) || byNumber.get(number)?.resolved) return;
      visited.add(number);
      stack.push(number);
      for (const blocker of byNumber.get(number)?.blockedBy ?? []) visit(blocker);
      stack.pop();
    }
    for (const ticket of ordered) visit(ticket.number);
    if (cycle) return { kind: "cycle", tickets: cycle.sort((a, b) => a - b) };
  }
  const blockers = [
    ...new Set(
      ordered
        .filter((ticket) => !ticket.resolved)
        .flatMap((ticket) => ticket.blockedBy.filter((number) => !byNumber.get(number)?.resolved)),
    ),
  ].sort((a, b) => a - b);
  return {
    kind: "blocked",
    tickets: blockers.length
      ? blockers
      : ordered
          .filter((ticket) => !ticket.resolved)
          .map((ticket) => ticket.number)
          .sort((a, b) => a - b),
  };
}
