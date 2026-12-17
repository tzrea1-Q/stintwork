// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { selectNextTicket } from "./ticket-sequence.js";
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
