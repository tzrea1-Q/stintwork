// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { transitionStartIntent, type StartIntent } from "./next-start.js";

const intent: StartIntent = {
  workItem: "first",
  cause: { stage: "clarify", commit: "abc" },
  targetStage: "spec",
  agent: "codex",
  settings: { permissionLevel: "ask" },
  startId: "start-1",
  state: "close-pending",
  attempts: [],
};

test("approval, reservation and binding advance a single authorized start", () => {
  const ready = transitionStartIntent(intent, { type: "approved" });
  const starting = transitionStartIntent(ready, { type: "reserve", attemptId: "attempt-1" });
  expect(starting).toMatchObject({
    state: "starting",
    attempts: [{ id: "attempt-1", marker: "stintwork-attempt-1" }],
  });
  expect(transitionStartIntent(starting, { type: "started", stintId: "stint-1" })).toMatchObject({
    state: "started",
    stintId: "stint-1",
  });
  expect(() =>
    transitionStartIntent(starting, { type: "reserve", attemptId: "attempt-2" }),
  ).toThrow();
  expect(() =>
    transitionStartIntent(intent, { type: "reserve", attemptId: "attempt-1" }),
  ).toThrow();
});

test("retry requires proof that the prior attempt is inactive", () => {
  const ready = transitionStartIntent(intent, { type: "approved" });
  const starting = transitionStartIntent(ready, { type: "reserve", attemptId: "attempt-1" });
  const failed = transitionStartIntent(starting, { type: "failed", code: "launch-failed" });
  expect(() => transitionStartIntent(failed, { type: "retry", inactive: false })).toThrow();
  expect(transitionStartIntent(failed, { type: "retry", inactive: true })).toMatchObject({
    state: "ready",
    lastFailure: { code: "launch-failed" },
  });
  const uncertain = transitionStartIntent(starting, {
    type: "uncertain",
    code: "ownership-unknown",
  });
  expect(() => transitionStartIntent(uncertain, { type: "retry", inactive: true })).toThrow();
});

test("intent storage replaces records atomically and refuses unsafe paths", async () => {
  const { mkdtempSync, rmSync, symlinkSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readStartIntent, writeStartIntent } = await import("./next-start.js");
  const root = mkdtempSync(join(tmpdir(), "next-start-"));
  try {
    expect(readStartIntent(root, "first")).toBeUndefined();
    writeStartIntent(root, intent);
    expect(readStartIntent(root, "first")).toEqual(intent);
    const ready = transitionStartIntent(intent, { type: "approved" });
    writeStartIntent(root, ready);
    expect(readStartIntent(root, "first")).toEqual(ready);
    const ticketIntent = { ...ready, ticket: 2 };
    writeStartIntent(root, ticketIntent);
    expect(readStartIntent(root, "first")).toEqual(ticketIntent);
    const resumed = {
      ...ticketIntent,
      cause: { stage: "implement", commit: "abc", ticket: 2, resume: true as const },
    };
    writeStartIntent(root, resumed);
    expect(readStartIntent(root, "first")).toEqual(resumed);
    writeStartIntent(root, {
      ...resumed,
      cause: { ...resumed.cause, resume: false },
    } as unknown as StartIntent);
    expect(() => readStartIntent(root, "first")).toThrow();
    writeStartIntent(root, { ...ready, ticket: -1 });
    expect(() => readStartIntent(root, "first")).toThrow();
    expect(() => writeStartIntent(root, { ...intent, workItem: "../outside" })).toThrow();
    symlinkSync(join(root, "outside"), join(root, ".stintwork/local/next-start/second.json"));
    expect(() => readStartIntent(root, "second")).toThrow();
    expect(() => writeStartIntent(root, { ...intent, workItem: "second" })).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("uncertain starts reconcile only with matching evidence or proof of inactivity", () => {
  const starting = transitionStartIntent(transitionStartIntent(intent, { type: "approved" }), {
    type: "reserve",
    attemptId: "attempt-1",
  });
  const uncertain = transitionStartIntent(starting, { type: "uncertain", code: "unknown" });
  expect(transitionStartIntent(uncertain, { type: "found", stintId: "stint-1" })).toMatchObject({
    state: "started",
    stintId: "stint-1",
  });
  expect(transitionStartIntent(uncertain, { type: "inactive" }).state).toBe("ready");
  expect(() => transitionStartIntent(starting, { type: "inactive" })).toThrow();
});

test("manual start supersedes a blocked or failed intent but never an active one", () => {
  const ready = transitionStartIntent(intent, { type: "approved" });
  const blocked = transitionStartIntent(ready, { type: "blocked", code: "login-required" });
  expect(transitionStartIntent(blocked, { type: "superseded", stintId: "manual" })).toMatchObject({
    state: "superseded",
    stintId: "manual",
  });
  const starting = transitionStartIntent(ready, { type: "reserve", attemptId: "attempt" });
  expect(() =>
    transitionStartIntent(starting, { type: "superseded", stintId: "manual" }),
  ).toThrow();
});
