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

test("a moved checkpoint is terminal and cannot be retried", () => {
  const failed = transitionStartIntent(intent, { type: "failed", code: "checkpoint-moved" });
  expect(failed).toMatchObject({ state: "failed", lastFailure: { code: "checkpoint-moved" } });
  expect(() => transitionStartIntent(failed, { type: "retry", inactive: true })).toThrow();
  expect(() => transitionStartIntent(intent, { type: "failed", code: "start-failed" })).toThrow();
  const blocked = transitionStartIntent(transitionStartIntent(intent, { type: "approved" }), {
    type: "blocked",
    code: "login-required",
  });
  expect(
    transitionStartIntent(blocked, { type: "failed", code: "checkpoint-moved" }),
  ).toMatchObject({ state: "failed", lastFailure: { code: "checkpoint-moved" } });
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
    const automatic = {
      ...ready,
      kind: "fix" as const,
      cause: {
        stage: "review",
        commit: "checkpoint",
        automaticFix: {
          reviewStintId: "review-1",
          reportCommit: "base",
          reportDigest: "a".repeat(64),
        },
      },
      targetStage: "review",
      findingIds: ["review-1:1"],
    };
    writeStartIntent(root, automatic);
    expect(readStartIntent(root, "first")).toEqual(automatic);
    writeStartIntent(root, {
      ...automatic,
      cause: {
        ...automatic.cause,
        automaticFix: { ...automatic.cause.automaticFix, reportDigest: "bad" },
      },
    });
    expect(() => readStartIntent(root, "first")).toThrow();
    const rereview = {
      ...ready,
      startId: "11111111-1111-4111-8111-111111111111",
      targetStage: "review",
      cause: { stage: "review", commit: "checkpoint", reReview: { fixStintId: "fix-1" } },
    };
    writeStartIntent(root, rereview);
    expect(readStartIntent(root, "first")).toEqual(rereview);
    writeStartIntent(root, { ...rereview, startId: "invalid" });
    expect(() => readStartIntent(root, "first")).toThrow();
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

test("merge conflict start intent validates its cause and permits no findings", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readStartIntent, writeStartIntent } = await import("./next-start.js");
  const root = mkdtempSync(join(tmpdir(), "merge-intent-"));
  try {
    const conflict = { mainBranch: "main", mainCommit: "a".repeat(64), paths: ["file"] };
    const value = {
      ...intent,
      kind: "fix" as const,
      cause: { ...intent.cause, reviewNote: "note", mergeConflicts: conflict },
    };
    writeStartIntent(root, value);
    expect(readStartIntent(root, "first")).toEqual(value);
    for (const invalid of [
      { ...value, findingIds: ["finding"] },
      { ...value, kind: undefined },
      { ...value, cause: { ...value.cause, mergeConflicts: { ...conflict, paths: [] } } },
      { ...value, cause: { ...value.cause, mergeConflicts: { ...conflict, mainCommit: "bad" } } },
      {
        ...value,
        cause: {
          ...value.cause,
          automaticFix: { reviewStintId: "x", reportCommit: "x", reportDigest: "a".repeat(64) },
        },
      },
    ]) {
      writeStartIntent(root, invalid);
      expect(() => readStartIntent(root, "first")).toThrow();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
