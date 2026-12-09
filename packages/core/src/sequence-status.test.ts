// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { sequenceStatus } from "./sequence-status.js";
import type { Ticket } from "./work-items.js";

const ticket = (number: number, status: string, blockedBy: number[] = []): Ticket => ({
  number,
  status,
  resolved: status === "resolved",
  blockedBy,
  blocked: false,
  slug: `ticket-${number}`,
  title: `Ticket ${number}`,
  path: `issues/${number}.md`,
  body: "",
  comments: [],
});
const open = {
  ticket: 1,
  status: "running" as const,
  waiting: false,
  stoppedTurn: false,
  unattended: false,
};

test("reports working, waiting and stopped turns", () => {
  expect(sequenceStatus([ticket(1, "ready-for-agent")], [open])).toEqual({
    state: "running",
    ticket: 1,
  });
  expect(sequenceStatus([ticket(1, "ready-for-agent")], [{ ...open, waiting: true }])).toEqual({
    state: "waiting",
    ticket: 1,
  });
  expect(
    sequenceStatus([ticket(1, "resolved")], [{ ...open, waiting: true, stoppedTurn: true }]),
  ).toEqual({ state: "stopped-turn", ticket: 1 });
});

test("distinguishes ended, failed, tracker and selection pauses from done", () => {
  expect(sequenceStatus([ticket(1, "resolved")], [{ ...open, status: "stopped" }])).toEqual({
    state: "paused",
    reason: "stint-ended",
    ticket: 1,
  });
  expect(sequenceStatus([ticket(1, "resolved")], [{ ...open, status: "finished" }])).toEqual({
    state: "paused",
    reason: "stint-ended",
    ticket: 1,
  });
  expect(sequenceStatus([ticket(1, "ready-for-agent")], [{ ...open, status: "failed" }])).toEqual({
    state: "paused",
    reason: "stint-failed",
    ticket: 1,
  });
  expect(sequenceStatus(null, [])).toEqual({ state: "paused", reason: "tracker-unavailable" });
  expect(sequenceStatus(null, [{ ...open, status: "failed" }])).toEqual({
    state: "paused",
    reason: "tracker-unavailable",
  });
  expect(sequenceStatus([ticket(1, "deferred"), ticket(2, "ready-for-agent", [1])], [])).toEqual({
    state: "paused",
    reason: "no-eligible",
    ticket: 2,
    selection: "blocked",
    tickets: [1],
  });
  expect(
    sequenceStatus([ticket(1, "resolved")], [{ ...open, status: "finished", unattended: true }]),
  ).toEqual({ state: "done" });
});

test("a failed automatic start pauses with its recorded ticket", () => {
  expect(
    sequenceStatus([ticket(1, "ready-for-agent")], [], { state: "failed", ticket: 1 }),
  ).toEqual({ state: "paused", reason: "start-failed", ticket: 1 });
});

test("reports cycles, missing dependencies and a corrected tracker without starting work", () => {
  expect(
    sequenceStatus([ticket(2, "ready-for-agent", [4]), ticket(4, "ready-for-agent", [2])], []),
  ).toEqual({ state: "paused", reason: "no-eligible", selection: "cycle", tickets: [2, 4] });
  expect(sequenceStatus([ticket(5, "ready-for-agent", [9])], [])).toEqual({
    state: "paused",
    reason: "no-eligible",
    selection: "unknown-blocker",
    ticket: 5,
    tickets: [9],
  });
  expect(sequenceStatus([ticket(2, "ready-for-agent")], [])).toEqual({
    state: "paused",
    reason: "no-eligible",
    selection: "ready",
    tickets: [2],
  });
  expect(
    sequenceStatus([ticket(1, "ready-for-agent")], [], { state: "starting", ticket: 1 }),
  ).toEqual({ state: "running", ticket: 1 });
});

test("blocked and uncertain starts retain their failure and failed endings remain paused", () => {
  for (const state of ["blocked", "uncertain"]) {
    expect(
      sequenceStatus([ticket(1, "ready-for-agent")], [], {
        state,
        ticket: 1,
        lastFailure: { code: "login-required" },
      }),
    ).toEqual({
      state: "paused",
      reason: "start-failed",
      ticket: 1,
      failure: state === "uncertain" ? "uncertain" : "login-required",
    });
  }
  for (const status of ["interrupted", "preparation-failed"]) {
    expect(sequenceStatus([ticket(1, "resolved")], [{ ...open, status }])).toEqual({
      state: "paused",
      reason: "stint-failed",
      ticket: 1,
    });
  }
});
