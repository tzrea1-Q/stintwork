// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { foldStintLog, isStintLogEntry, mergeStintEvent, type StintLogEntry } from "./stints.js";

test("conversation events preserve history and project waiting and finishing state", () => {
  const entries: StintLogEntry[] = [
    {
      type: "started",
      at: "2026-11-30T00:00:00Z",
      stint: {
        id: "s",
        workItem: "item",
        stage: "clarify",
        ticket: null,
        agent: "codex",
        worktree: { path: "/tmp/item", branch: "stintwork/item" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Brief" },
      },
    },
    {
      type: "event",
      at: "2026-11-30T00:00:01Z",
      event: { type: "conversation_state", state: "waiting" },
    },
    {
      type: "event",
      at: "2026-11-30T00:00:02Z",
      event: { type: "developer_message", id: "reply", text: "Answer" },
    },
    {
      type: "event",
      at: "2026-11-30T00:00:03Z",
      event: { type: "conversation_state", state: "waiting" },
    },
    {
      type: "event",
      at: "2026-11-30T00:00:04Z",
      event: { type: "conversation_state", state: "finishing" },
    },
  ];
  expect(entries.every(isStintLogEntry)).toBe(true);
  expect(foldStintLog(entries.slice(0, 2))).toMatchObject({ waiting: true, finishing: false });
  expect(foldStintLog(entries.slice(0, 3))).toMatchObject({ waiting: false });
  expect(foldStintLog(entries)).toMatchObject({
    waiting: false,
    finishing: true,
    events: expect.arrayContaining([{ type: "developer_message", id: "reply", text: "Answer" }]),
  });
});

test("reply delivery transitions fold into the original message in order", () => {
  const entries: StintLogEntry[] = [
    {
      type: "event",
      at: "1",
      event: { type: "developer_message", id: "a", text: "First", delivery: "queued" },
    },
    {
      type: "event",
      at: "2",
      event: { type: "developer_message", id: "b", text: "Second", delivery: "queued" },
    },
    { type: "event", at: "3", event: { type: "reply_delivery", id: "a", delivery: "delivered" } },
    { type: "event", at: "4", event: { type: "reply_delivery", id: "b", delivery: "undelivered" } },
  ];
  expect(entries.every(isStintLogEntry)).toBe(true);
  let events: import("./stints.js").StintEvent[] = [];
  for (const entry of entries)
    if (entry.type === "event") events = mergeStintEvent(events, entry.event);
  expect(events).toEqual([
    { type: "developer_message", id: "a", text: "First", delivery: "delivered" },
    { type: "developer_message", id: "b", text: "Second", delivery: "undelivered" },
  ]);
});

test("duplicate delivery of a queued message preserves edits, distinct repetitions and delivery state", () => {
  const message = {
    type: "developer_message",
    id: "a",
    text: "Draft",
    delivery: "queued",
  } as const;
  let events = mergeStintEvent([message], { type: "reply_edit", id: "a", text: "Same" });
  events = mergeStintEvent(events, { ...message, id: "b", text: "Same" });
  events = mergeStintEvent(events, { type: "reply_delivery", id: "a", delivery: "uncertain" });
  expect(mergeStintEvent(events, message)).toEqual([
    { ...message, text: "Same", delivery: "uncertain" },
    { ...message, id: "b", text: "Same" },
  ]);
});

test("later fragments and replacements keep the origin of the first fragment", () => {
  const answer = { type: "message", id: "a", text: "No" } as const;
  const report = { ...answer, id: "b", collection: "findings" } as const;
  let events = mergeStintEvent([answer], report);
  events = mergeStintEvent(
    events,
    { type: "message_delta", id: "a", text: " findings" },
    "handoff",
  );
  expect(mergeStintEvent(events, { ...answer, id: "b", text: "No findings" })).toEqual([
    { ...answer, text: "No findings" },
    { ...report, text: "No findings" },
  ]);
});

test("reconstructs queued replies and marks only the interrupted turn uncertain", async () => {
  const { reconstructReplies } = await import("./stints.js");
  const entries: StintLogEntry[] = [
    {
      type: "event",
      at: "1",
      event: { type: "developer_message", id: "a", text: "First", delivery: "queued" },
    },
    { type: "event", at: "2", event: { type: "reply_delivery", id: "a", delivery: "delivered" } },
    {
      type: "event",
      at: "3",
      event: { type: "developer_message", id: "b", text: "Second", delivery: "queued" },
    },
    {
      type: "event",
      at: "4",
      event: { type: "developer_message", id: "c", text: "Third", delivery: "queued" },
    },
  ];
  expect(reconstructReplies(entries, { phase: "work", reply: "a" })).toEqual({
    queued: [
      { id: "b", text: "Second" },
      { id: "c", text: "Third" },
    ],
    uncertain: ["a"],
  });
  const legacy: StintLogEntry[] = [
    {
      type: "recovery",
      version: 1,
      at: "0",
      kind: "phase",
      attemptId: "old",
      progress: { phase: "waiting" },
    },
    ...entries,
  ];
  expect(reconstructReplies(legacy, { phase: "work" }).uncertain).toEqual(["a"]);
  expect(reconstructReplies(legacy, { phase: "waiting" }).uncertain).toEqual(["a"]);
  expect(reconstructReplies(entries, { phase: "waiting" }).uncertain).toEqual([]);
  expect(reconstructReplies(entries, { phase: "work", reply: "b" }).uncertain).toEqual(["b"]);
});

test("live and replayed turn start follows delivery, not the queued reply", () => {
  const entries: StintLogEntry[] = [
    {
      type: "started",
      at: "2025-01-01T00:00:00Z",
      stint: {
        id: "s",
        workItem: "item",
        stage: "clarify",
        ticket: null,
        agent: "codex",
        worktree: { path: "/tmp/item", branch: "branch" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Brief" },
      },
    },
    {
      type: "event",
      at: "2026-01-01T00:00:00Z",
      event: { type: "conversation_state", state: "working" },
    },
    {
      type: "event",
      at: "2026-01-01T00:00:05Z",
      event: { type: "developer_message", id: "r", text: "Continue", delivery: "queued" },
    },
    {
      type: "event",
      at: "2026-02-01T00:00:00Z",
      event: { type: "reply_delivery", id: "r", delivery: "delivered" },
    },
  ];
  expect(foldStintLog(entries.slice(0, 3))?.currentTurnStartedAt).toBe("2026-01-01T00:00:00Z");
  expect(foldStintLog(entries)?.currentTurnStartedAt).toBe("2026-02-01T00:00:00Z");
});

test("recovery keeps a plan revision ahead of older queued replies", async () => {
  const { reconstructReplies } = await import("./stints.js");
  const at = "2026-12-02T00:00:00Z";
  const entries = [
    {
      type: "event" as const,
      at,
      event: {
        type: "developer_message" as const,
        id: "older",
        text: "Earlier",
        delivery: "queued" as const,
      },
    },
    {
      type: "event" as const,
      at,
      event: {
        type: "developer_message" as const,
        id: "revision",
        text: "Change the design",
        priority: "plan-revision" as const,
        delivery: "queued" as const,
      },
    },
  ];
  expect(reconstructReplies(entries).queued).toEqual([
    { id: "revision", text: "Change the design" },
    { id: "older", text: "Earlier" },
  ]);
});

test("edits and withdrawals replay without changing queue order", async () => {
  const { reconstructReplies } = await import("./stints.js");
  const entries: StintLogEntry[] = [
    {
      type: "event",
      at: "1",
      event: { type: "developer_message", id: "a", text: "First", delivery: "queued" },
    },
    {
      type: "event",
      at: "2",
      event: { type: "developer_message", id: "b", text: "Second", delivery: "queued" },
    },
    {
      type: "event",
      at: "3",
      event: { type: "developer_message", id: "c", text: "Third", delivery: "queued" },
    },
    { type: "event", at: "4", event: { type: "reply_edit", id: "b", text: "Edited second" } },
    { type: "event", at: "5", event: { type: "reply_delivery", id: "a", delivery: "withdrawn" } },
  ];
  expect(entries.every(isStintLogEntry)).toBe(true);
  expect(reconstructReplies(entries).queued).toEqual([
    { id: "b", text: "Edited second" },
    { id: "c", text: "Third" },
  ]);
  let events: import("./stints.js").StintEvent[] = [];
  for (const entry of entries)
    if (entry.type === "event") events = mergeStintEvent(events, entry.event);
  expect(events).toEqual([
    { type: "developer_message", id: "a", text: "First", delivery: "withdrawn" },
    { type: "developer_message", id: "b", text: "Edited second", delivery: "queued" },
    { type: "developer_message", id: "c", text: "Third", delivery: "queued" },
  ]);
  events = mergeStintEvent(events, { type: "reply_delivery", id: "b", delivery: "delivered" });
  events = mergeStintEvent(events, { type: "reply_edit", id: "b", text: "Too late" });
  expect(events[1]).toEqual({
    type: "developer_message",
    id: "b",
    text: "Edited second",
    delivery: "delivered",
  });
});
