// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { foldStintLog, isStintLogEntry, type StintLogEntry } from "./stints.js";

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
