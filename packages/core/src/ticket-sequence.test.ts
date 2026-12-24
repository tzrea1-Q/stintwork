// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import type { StintSummary } from "./stints.js";
import type { TicketScope } from "./start-intent.js";
import {
  eligibleTickets,
  selectNextTicket,
  ticketBaseline,
  ticketsForSelection,
} from "./ticket-sequence.js";
import type { Ticket } from "./work-items.js";

function ticket(number: number, status: string, blockedBy: number[] = []): Ticket {
  return {
    number,
    status,
    blockedBy,
    resolved: status === "resolved",
    blocked: false,
    slug: `ticket-${number}`,
    title: `Ticket ${number}`,
    path: `issues/${number}.md`,
    body: "",
    comments: [],
  };
}

test("only a pre-existing resolution survives without a verified attempt", () => {
  const item = {
    stage: "implement",
    stages: {},
    tickets: [
      ticket(1, "resolved"),
      ticket(2, "ready-for-agent"),
      ticket(3, "ready-for-agent", [1]),
      ticket(4, "ready-for-agent", [2]),
    ],
    stints: [] as StintSummary[],
  };
  const baseline = ticketBaseline(item, item.stage);
  item.tickets[1] = ticket(2, "resolved");
  const nextStart = {
    ...baseline,
    workItem: "first",
    state: "starting" as const,
    targetStage: item.stage,
    cause: { stage: "tickets", commit: "base" },
    agent: "codex",
    settings: { permissionLevel: "ask" as const },
    startId: "one",
    attempts: [],
  };
  expect(eligibleTickets(ticketsForSelection({ ...item, nextStart })).map((t) => t.number)).toEqual(
    [3],
  );
  const attempt: StintSummary = {
    ...baseline,
    id: "first",
    workItem: "first",
    stage: item.stage,
    ticket: 3,
    agent: "codex",
    status: "running",
    worktree: { path: "/ticket", branch: "stintwork-tickets/first/03-first" },
    startedAt: "2026-12-01T00:00:00Z",
    endedAt: null,
    checkpointCommit: null,
    handoff: null,
  };
  item.stints.push(attempt);
  expect(ticketBaseline(item, item.stage)).toEqual({});
  expect(ticketsForSelection(item).map((t) => t.resolved)).toEqual([true, false, false, false]);
  expect(item.tickets[1].resolved).toBe(true);
});

test("selects the lowest ready ticket whose blockers are resolved, skipping deferred work", () => {
  expect(
    selectNextTicket([
      ticket(3, "ready-for-agent"),
      ticket(1, "deferred"),
      ticket(2, "ready-for-agent", [1]),
    ]),
  ).toEqual({ kind: "ready", ticket: 3 });
  expect(selectNextTicket([ticket(3, "ready-for-agent"), ticket(2, "ready-for-agent")])).toEqual({
    kind: "ready",
    ticket: 2,
  });
  expect(selectNextTicket([ticket(1, "resolved"), ticket(2, "ready-for-agent", [1])])).toEqual({
    kind: "ready",
    ticket: 2,
  });
});

test("reports resolved, unavailable, unknown, cyclic and unresolved blockers", () => {
  expect(selectNextTicket(null)).toEqual({ kind: "tracker-unavailable" });
  expect(selectNextTicket([ticket(1, "resolved")])).toEqual({ kind: "all-resolved" });
  expect(selectNextTicket([ticket(1, "ready-for-agent", [99])])).toEqual({
    kind: "unknown-blocker",
    tickets: [99],
  });
  expect(
    selectNextTicket([
      ticket(1, "ready-for-agent", [2]),
      ticket(2, "ready-for-agent", [1]),
      ticket(3, "ready-for-agent", [2]),
    ]),
  ).toEqual({ kind: "cycle", tickets: [1, 2] });
  expect(selectNextTicket([ticket(1, "deferred"), ticket(2, "ready-for-agent", [1])])).toEqual({
    kind: "blocked",
    tickets: [1],
  });
});

test("a frozen round does not include tickets unblocked during that round", () => {
  const scope = { kind: "round" as const, tickets: [1, 3], round: 1 };
  expect(
    selectNextTicket(
      [ticket(1, "resolved"), ticket(2, "ready-for-agent", [1]), ticket(3, "ready-for-agent")],
      scope,
    ),
  ).toEqual({ kind: "ready", ticket: 3 });
  expect(
    selectNextTicket(
      [ticket(1, "resolved"), ticket(2, "ready-for-agent", [1]), ticket(3, "resolved")],
      scope,
    ),
  ).toEqual({ kind: "round-done", round: 1 });
  expect(selectNextTicket([ticket(1, "resolved")], scope)).toEqual({ kind: "tracker-unavailable" });
  expect(
    selectNextTicket([ticket(1, "resolved"), ticket(2, "ready-for-agent")], {
      kind: "ticket",
      ticket: 1,
    }),
  ).toEqual({ kind: "ticket-done", ticket: 1 });
});

test("eligibility is rechecked within the authorized set, including members beyond five", () => {
  const tickets = [6, 3, 5, 2, 1, 4].map((n) => ticket(n, "ready-for-agent"));
  tickets.push(ticket(7, "ready-for-agent", [1]), ticket(8, "deferred"));
  const numbers = (scope?: TicketScope) => eligibleTickets(tickets, scope).map((t) => t.number);
  const round = { kind: "round" as const, tickets: numbers(), round: 1 };
  const single = { kind: "ticket" as const, ticket: 6 };
  expect(round.tickets).toEqual([1, 2, 3, 4, 5, 6]);
  expect(numbers(single)).toEqual([6]);
  tickets.splice(
    0,
    tickets.length,
    ticket(1, "resolved"),
    ticket(2, "deferred"),
    ticket(3, "ready-for-agent", [2]),
    ticket(4, "resolved"),
    ticket(5, "resolved"),
    ticket(6, "ready-for-agent"),
    ticket(7, "ready-for-agent", [1]),
    ticket(8, "ready-for-agent"),
  );
  expect(numbers(round)).toEqual([6]);
  expect(numbers({ kind: "all" })).toEqual([6, 7, 8]);
  tickets[5].resolved = true;
  expect(numbers(single)).toEqual([]);
  expect(selectNextTicket(tickets, single)).toEqual({ kind: "ticket-done", ticket: 6 });
  expect(selectNextTicket(tickets, round)).toEqual({ kind: "blocked", tickets: [2] });
  expect(numbers()).toEqual([7, 8]);
});

test("a limited pause reports dependencies of the selected tickets only", () => {
  const tickets = [
    ticket(1, "deferred"),
    ticket(2, "ready-for-agent", [99]),
    ticket(3, "ready-for-agent", [4]),
    ticket(4, "ready-for-agent", [3]),
  ];
  expect(selectNextTicket(tickets, { kind: "round", round: 1, tickets: [1] })).toEqual({
    kind: "blocked",
    tickets: [1],
  });
  expect(selectNextTicket(tickets, { kind: "ticket", ticket: 4 })).toEqual({
    kind: "cycle",
    tickets: [3, 4],
  });
});
