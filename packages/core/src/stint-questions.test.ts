// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { foldStintLog, isStintLogEntry, type StintLogEntry } from "./stints.js";
import { pendingStintQuestions } from "./stint-questions.js";

const start: StintLogEntry = {
  type: "started",
  at: "2026-01-01T00:00:00Z",
  stint: {
    id: "s",
    workItem: "w",
    stage: "clarify",
    ticket: null,
    agent: "codex",
    worktree: { path: "/tmp/w", branch: "w" },
    baseCommit: "x",
    brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
  },
};
const event = <T extends StintLogEntry & { type: "event" }>(value: T) => value;
const request = event({
  type: "event",
  at: start.at,
  event: {
    type: "question_request",
    requestId: "one",
    message: "Choose",
    questions: [],
    schema: { type: "object", properties: {} },
  },
});
test("replays questions and expires pending callbacks at restart; reissued requests are fresh", () => {
  expect(isStintLogEntry(request)).toBe(true);
  const active = foldStintLog([start, request]);
  expect(active && pendingStintQuestions(active)).toHaveLength(1);
  const restarted = foldStintLog([
    start,
    request,
    { type: "recovery", version: 1, at: start.at, kind: "resume", state: "resuming" },
  ]);
  expect(restarted && pendingStintQuestions(restarted)).toEqual([]);
  expect(restarted?.events.at(-1)).toEqual({
    type: "question_answer",
    requestId: "one",
    answers: {},
    outcome: "expired",
  });
  const renewed = event({ ...request, event: { ...request.event, requestId: "two" } });
  const reply = event({
    type: "event",
    at: start.at,
    event: {
      type: "question_answer",
      requestId: "two",
      answers: { choice: "yes" },
      outcome: "accept",
    },
  });
  expect(isStintLogEntry(reply)).toBe(true);
  const replay = foldStintLog([
    start,
    request,
    { type: "recovery", version: 1, at: start.at, kind: "resume", state: "resuming" },
    renewed,
    reply,
  ]);
  expect(replay && pendingStintQuestions(replay)).toEqual([]);
  expect(replay?.events.at(-1)).toEqual(reply.event);
});

test("stop cancels old questions and a later question can be pending", () => {
  const stop: StintLogEntry = {
    type: "recovery",
    version: 1,
    at: start.at,
    kind: "stop_requested",
  };
  const stopped = foldStintLog([start, request, stop]);
  expect(stopped?.events.at(-1)).toEqual({
    type: "question_answer",
    requestId: "one",
    answers: {},
    outcome: "cancel",
  });
  const later = event({ ...request, event: { ...request.event, requestId: "later" } });
  const renewed = foldStintLog([start, request, stop, later]);
  expect(renewed && pendingStintQuestions(renewed).map(({ requestId }) => requestId)).toEqual([
    "later",
  ]);
  expect(
    isStintLogEntry(
      event({
        type: "event",
        at: start.at,
        event: { type: "collaboration", mode: "plan", reason: "question stage" },
      }),
    ),
  ).toBe(true);
});

test("a durable cancellation following the stop boundary is not duplicated in replay", () => {
  const stop: StintLogEntry = {
    type: "recovery",
    version: 1,
    at: start.at,
    kind: "stop_requested",
  };
  const cancel = event({
    type: "event",
    at: start.at,
    event: { type: "question_answer", requestId: "one", answers: {}, outcome: "cancel" },
  });
  const replay = foldStintLog([start, request, stop, cancel]);
  expect(replay?.events.filter((item) => item.type === "question_answer")).toEqual([cancel.event]);
});
