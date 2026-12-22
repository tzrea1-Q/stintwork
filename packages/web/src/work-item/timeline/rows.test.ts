// SPDX-License-Identifier: Apache-2.0

import { mergeStintEvent, type StintEvent } from "@stintwork/core";
import { expect, test } from "vitest";
import { fixtureEvents } from "../../../e2e/timeline.fixture";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import {
  deriveTimelineRows,
  followAfterDisclosureScroll,
  followAfterScroll,
  resolveDisclosureScrollTop,
  resolveTimelineIsAtEnd,
  shouldFollowWorkGroupAppend,
} from "./rows";
import {
  commandDisplayText,
  liveThoughtLine,
  resolveWorkEntryToolPresentation,
  summarizeToolGroup,
  toolGroupAction,
} from "./summary";

const base = { status: "finished" as const, waiting: false, finishing: false };
test("only an applied queued choice creates a conversation line", () => {
  const initial: StintEvent = {
    type: "other",
    kind: "settings_applied",
    update: { setting: "model", value: "a" },
  };
  const requested: StintEvent = {
    type: "other",
    kind: "settings_requested",
    update: { setting: "model", value: "b" },
  };
  const applied: StintEvent = {
    type: "other",
    kind: "settings_applied",
    update: { setting: "model", value: "b" },
  };
  const rows = deriveTimelineRows({ ...base, events: [initial, requested, applied] });
  expect(rows).toContainEqual({ kind: "message", event: applied });
  expect(rows).not.toContainEqual({ kind: "message", event: initial });
  const start: StintEvent = {
    type: "other",
    kind: "settings_requested",
    update: { setting: "model", value: "b", source: "manual" },
  };
  expect(deriveTimelineRows({ ...base, events: [start, applied] })).not.toContainEqual({
    kind: "message",
    event: applied,
  });
});
test("a carried setting is visible in the conversation", () => {
  const notice: StintEvent = {
    type: "other",
    kind: "settings_carried",
    update: { setting: "model", value: "b" },
  };
  expect(deriveTimelineRows({ ...base, events: [notice] })).toContainEqual({
    kind: "message",
    event: notice,
  });
});
test("an unavailable setting remains visible after preparation and a completed turn", () => {
  const notice: StintEvent = {
    type: "other",
    kind: "settings_unavailable",
    update: { setting: "model", value: "old", currentValue: "default" },
  };
  const rows = deriveTimelineRows({
    ...base,
    events: [
      { type: "message", id: "agent-preparation-1", text: "Preparing" },
      notice,
      { type: "conversation_state", state: "working" },
      { type: "message", id: "1", text: "Answer" },
      { type: "conversation_state", state: "waiting" },
    ],
  });
  expect(rows).toContainEqual({ kind: "message", event: notice });
});
test("completed turns leave all genuine messages in their original order", () => {
  const events: StintEvent[] = fixtureEvents().filter(
    (event) =>
      event.type !== "permission_request" &&
      event.type !== "conversation_state" &&
      event.type !== "developer_message",
  );
  events.push(
    { type: "message", id: "intermediate-meta", text: "Intermediate footer check" },
    { type: "message", id: "terminal-meta", text: "Terminal footer check" },
    { type: "tool_call", toolCallId: "live-command", kind: "execute" },
    {
      type: "developer_message",
      id: "reply",
      text: "Continue fixture turn",
      delivery: "delivered",
    },
    { type: "tool_call", toolCallId: "next", kind: "read" },
  );
  const rows = deriveTimelineRows({ ...base, events });
  expect(
    rows
      .flatMap((row) =>
        row.kind === "message" && row.event.type === "message" ? [row.event.text] : [],
      )
      .slice(-3),
  ).toEqual(["Latest fixture message", "Intermediate footer check", "Terminal footer check"]);
});
test("folds work and setup while leaving messages and permissions visible and telemetry absent", () => {
  const events: StintEvent[] = [
    { type: "message", id: "agent-preparation-1", text: "setup" },
    { type: "other", kind: "usage_update", update: {} },
    { type: "tool_call", toolCallId: "one", kind: "execute" },
    { type: "file_edit", toolCallId: "edit", path: "a" },
    { type: "message", id: "answer", text: "Answer" },
    { type: "conversation_state", state: "waiting" },
    { type: "developer_message", id: "reply", text: "Reply", delivery: "queued" },
  ];
  const rows = deriveTimelineRows({ ...base, events });
  expect(rows.map((row) => row.kind)).toEqual([
    "worktree-setup",
    "turn-fold",
    "message",
    "message",
  ]);
  expect(summarizeToolGroup(events, en)).toBe("Ran 1 command, edited 1 file");
});

test("summarizes mixed actions and thoughts, and safely unwraps shell commands", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "a", kind: "execute" },
    { type: "tool_call", toolCallId: "b", kind: "read" },
    { type: "tool_call", toolCallId: "c", kind: "other" },
    { type: "thought", id: "t", text: "Consider" },
  ];
  expect(summarizeToolGroup(events, en)).toBe(
    "Ran 1 command, read 1 file, performed 1 other action",
  );
  expect(summarizeToolGroup(events, zhCN)).toBe(
    "执行了 1 条命令、读取了 1 个文件，另有 1 项其他操作",
  );
  expect(summarizeToolGroup([events[3], events[3]], en)).toBe("Thought (×2)");
  expect(commandDisplayText('/bin/zsh -lc "printf \\"ready\\""')).toBe('printf "ready"');
  expect(commandDisplayText(`/bin/zsh -lc 'rg --glob '"'"'!*.test.*'"'"' src | head -20'`)).toBe(
    "rg --glob '!*.test.*' src | head -20",
  );
  expect(
    commandDisplayText(
      `/bin/zsh -lc "rg -n --glob '"'!**/*.test.*'"' 'archive|stage' src | head -20 && git status"`,
    ),
  ).toBe("rg -n --glob '!**/*.test.*' 'archive|stage' src | head -20 && git status");
  expect(commandDisplayText("bash -lc 'printf ready' extra")).toBe("bash -lc 'printf ready' extra");
});

test("questions and attempt boundaries split consecutive work groups", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "a", kind: "execute" },
    { type: "tool_call", toolCallId: "b", kind: "read" },
    { type: "tool_call", toolCallId: "bad", kind: "execute", status: "failed" },
    { type: "question_request", requestId: "q", message: "Choose", questions: [], schema: {} },
    { type: "question_answer", requestId: "q", outcome: "accept", answers: {} },
    { type: "tool_call", toolCallId: "c", kind: "execute" },
    { type: "other", kind: "attempt_boundary", update: {} },
    { type: "tool_call", toolCallId: "d", kind: "execute" },
    { type: "message", id: "end", text: "Done" },
  ];
  const [fold] = deriveTimelineRows({ ...base, events });
  expect(fold.kind).toBe("turn-fold");
  if (fold.kind === "turn-fold")
    expect(fold.rows.map((row) => row.kind)).toEqual([
      "work-toggle",
      "message",
      "message",
      "work-single",
      "work-single",
    ]);
});

test("a later turn without a working marker never inherits the first turn start", () => {
  const rows = deriveTimelineRows({
    ...base,
    startedAt: "2026-01-01T00:00:00Z",
    endedAt: "2026-01-01T00:40:25Z",
    events: [
      { type: "conversation_state", state: "working", at: "2026-01-01T00:00:00Z" },
      { type: "message", id: "first", text: "First" },
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:10Z" },
      { type: "message", id: "later", text: "Later", at: "2026-01-01T00:40:20Z" },
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:40:25Z" },
    ],
  });
  expect(rows.filter((row) => row.kind === "turn-fold")).toMatchObject([
    { duration: 10000 },
    { duration: 5000 },
  ]);
});

test("handoff work starts at finishing rather than the first turn", () => {
  const rows = deriveTimelineRows({
    ...base,
    startedAt: "2026-01-01T00:00:00Z",
    endedAt: "2026-01-01T00:40:13Z",
    events: [
      { type: "conversation_state", state: "working", at: "2026-01-01T00:00:00Z" },
      { type: "message", id: "first", text: "First" },
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:10Z" },
      { type: "conversation_state", state: "finishing", at: "2026-01-01T00:40:00Z" },
      { type: "thought", id: "handoff", text: "Preparing handoff" },
    ],
  });
  expect(rows.filter((row) => row.kind === "turn-fold")).toMatchObject([
    { duration: 10000 },
    { duration: 13000 },
  ]);
});
test("updates retain their original position in live output and replay", () => {
  const first: StintEvent[] = [
    { type: "tool_call", toolCallId: "one", kind: "execute" },
    { type: "message", id: "answer", text: "Answer" },
  ];
  const updated = mergeStintEvent(first, {
    type: "tool_call_update",
    toolCallId: "one",
    output: "done",
  });
  expect(deriveTimelineRows({ ...base, events: updated })).toMatchObject([
    { kind: "turn-fold", rows: [{ kind: "work-single", events: [{ output: "done" }] }] },
    { kind: "message", event: { text: "Answer" } },
  ]);
  expect(updated[0]).toMatchObject({ output: "done" });
});
test("follow re-arms near the end and only follows a work-group append at its end", () => {
  expect(resolveTimelineIsAtEnd(1000, 560, 400)).toBe(true);
  expect(resolveTimelineIsAtEnd(1000, 559, 400)).toBe(false);
  expect(shouldFollowWorkGroupAppend([{ id: "a" }], [{ id: "a" }, { id: "b" }], 1)).toBe(true);
  expect(shouldFollowWorkGroupAppend([{ id: "a" }], [{ id: "b" }, { id: "a" }], 0)).toBe(false);
  expect(liveThoughtLine("**Inspect files**\nLonger detail.")).toBe("Inspect files");
  expect(followAfterScroll(true, false, false)).toBe(true);
  expect(followAfterScroll(true, false, true)).toBe(false);
  expect(followAfterScroll(false, false, false)).toBe(false);
  expect(followAfterScroll(false, true, false)).toBe(true);
  expect(followAfterDisclosureScroll(true, false)).toBe(false);
  expect(followAfterDisclosureScroll(false, true)).toBe(false);
  expect(followAfterDisclosureScroll(true, true)).toBe(true);
  expect(resolveDisclosureScrollTop(400, 170, 220)).toBe(350);
  expect(resolveDisclosureScrollTop(400, 260, 220)).toBe(440);
});

test("failed preparation is one attempt and completed turns use recorded boundaries", () => {
  expect(deriveTimelineRows({ ...base, status: "preparation-failed", events: [] })).toEqual([
    { kind: "attempt-fold" },
  ]);
  const rows = deriveTimelineRows({
    ...base,
    startedAt: "2026-01-01T00:00:00Z",
    events: [
      { type: "conversation_state", state: "working", at: "2026-01-01T00:00:02Z" },
      { type: "thought", id: "thinking", text: "Inspecting" },
      { type: "message", id: "answer", text: "Done" },
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:16Z" },
    ],
  });
  expect(rows).toMatchObject([
    { kind: "turn-fold", duration: 14000 },
    { kind: "message", event: { text: "Done" } },
  ]);
});

test("tool presentation classifies failed commands and edit operations", () => {
  const command = {
    type: "tool_call" as const,
    toolCallId: "cmd",
    kind: "execute",
    status: "failed" as const,
  };
  expect(resolveWorkEntryToolPresentation(command)).toEqual({ action: "execute", failed: true });
  expect(toolGroupAction({ ...command, kind: "edit" })).toBe("edit");
});

test("a queued reply does not make the active turn look finished", () => {
  const rows = deriveTimelineRows({
    status: "running",
    waiting: false,
    finishing: false,
    events: [
      { type: "tool_call", toolCallId: "command", kind: "execute" },
      { type: "developer_message", id: "queued", text: "Later", delivery: "queued" },
    ],
  });
  expect(rows.map((row) => row.kind)).toEqual(["working", "work-live", "message"]);
  const continued = deriveTimelineRows({
    status: "running",
    waiting: false,
    finishing: false,
    events: [
      { type: "tool_call", toolCallId: "command", kind: "execute" },
      { type: "developer_message", id: "queued", text: "Later", delivery: "queued" },
      { type: "message", id: "progress", text: "Progress" },
    ],
  });
  expect(continued.map((row) => row.kind)).toEqual([
    "working",
    "work-single",
    "message",
    "message",
  ]);
});

test("a completed turn retains its duration around a permission record", () => {
  const rows = deriveTimelineRows({
    ...base,
    startedAt: "2026-01-01T00:00:00Z",
    events: [
      { type: "thought", id: "thought", text: "Inspect" },
      {
        type: "permission_request",
        requestId: "p",
        toolCallId: "c",
        title: null,
        kind: null,
        automatic: false,
        options: [],
      },
      { type: "message", id: "answer", text: "Done" },
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:14Z" },
    ],
  });
  expect(rows[0]).toMatchObject({ kind: "turn-fold", duration: 14000 });
  expect(rows[1]).toMatchObject({ kind: "message", event: { type: "permission_request" } });
  expect(rows[2]).toMatchObject({ kind: "message", event: { text: "Done" } });
});

test("preparation duration ends at the first agent turn, falling back to working state", () => {
  const events: StintEvent[] = [
    { type: "message", id: "agent-preparation-1", text: "Preparing" },
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:14Z" },
    { type: "message", id: "answer", text: "Hello" },
  ];
  const stint = { ...base, events, startedAt: "2026-01-01T00:00:00Z" };
  expect(deriveTimelineRows(stint)[0]).toMatchObject({ kind: "worktree-setup", duration: 14000 });
  expect(
    deriveTimelineRows({ ...stint, firstAgentTurnAt: "2026-01-01T00:00:09Z" })[0],
  ).toMatchObject({ duration: 9000 });
  expect(deriveTimelineRows({ ...stint, events: events.slice(0, 1) })[0]).toEqual({
    kind: "worktree-setup",
    events: events.slice(0, 1),
  });
});

test("only recorded collection messages leave the exchange, even with identical wording", () => {
  const handoff = {
    stint: "a",
    agent: "codex",
    stoppedAt: "Done.",
    unresolved: "None",
    nextStep: "Review.",
  };
  const text = "## Where I stopped\nDone.\n## Unresolved\nNone\n## Suggested next\nReview.";
  const events: StintEvent[] = [
    { type: "message", id: "a", text },
    { type: "message", id: "b", text },
    { type: "conversation_state", state: "finishing" },
    { type: "message", id: "legacy", text },
    { type: "message", id: "collected", collection: "handoff", text },
    { type: "thought", id: "thought", text: "Checking" },
    { type: "message", id: "first", collection: "findings", text: "No " },
    { type: "message", id: "second", collection: "findings", text: "findings" },
  ];
  for (const status of ["running", "finished"] as const) {
    const rows = deriveTimelineRows({ ...base, status, finishing: true, events, handoff });
    expect(rows.flatMap((row) => (row.kind === "message" ? [row.event] : []))).toEqual([
      events[0],
      events[1],
      events[3],
    ]);
    expect(JSON.stringify(rows)).toContain("Checking");
  }
});

test("preparation keeps install output together before agent work and after a late setup update", () => {
  const events: StintEvent[] = [
    { type: "message", id: "agent-preparation-1", text: "Agent source" },
    {
      type: "message",
      id: "workflow",
      text: "Workflow written",
      message: { code: "stream.wroteWorkflow", params: { agent: "Codex" } },
    },
    {
      type: "message",
      id: "setup-1",
      text: "Installing",
      message: {
        code: "stream.installDependencies",
        params: { manager: "pnpm", connection: "online" },
      },
    },
    { type: "message", id: "setup-2", text: "pnpm output one" },
    { type: "message", id: "setup-3", text: "pnpm output two" },
    {
      type: "message",
      id: "setup-4",
      text: "Ready",
      message: { code: "stream.dependenciesReady" },
    },
    { type: "message", id: "legacy-preparation", text: "Uncoded preparation output" },
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:14Z" },
    { type: "thought", id: "thinking", text: "Agent thought" },
    { type: "message", id: "1", text: "Agent question" },
    { type: "message", id: "setup-5", text: "Late setup output" },
    { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:30Z" },
  ];
  const rows = deriveTimelineRows({ ...base, events, startedAt: "2026-01-01T00:00:00Z" });
  expect(rows[0]).toMatchObject({
    kind: "worktree-setup",
    events: [events[0], events[1], events[2], events[3], events[4], events[5], events[10]],
  });
  expect(rows[1]).toMatchObject({ kind: "message", event: events[6] });
  expect(rows[2]).toMatchObject({
    kind: "turn-fold",
    rows: [{ kind: "work-toggle", events: [events[8]] }],
  });
  expect(rows[3]).toMatchObject({ kind: "message", event: events[9] });
  expect(
    deriveTimelineRows({
      status: "running",
      waiting: false,
      finishing: false,
      events: events.slice(0, 7),
    })[0],
  ).toMatchObject({ kind: "worktree-setup", events: events.slice(0, 6) });

  const earlyAgent: StintEvent[] = [
    events[0],
    events[3],
    events[6],
    { type: "message", id: "1", text: "Early agent output" },
    events[7],
    events[10],
  ];
  const earlyRows = deriveTimelineRows({ ...base, events: earlyAgent });
  expect(earlyRows[0]).toMatchObject({
    kind: "worktree-setup",
    events: [earlyAgent[0], earlyAgent[1], earlyAgent[5]],
  });
  expect(JSON.stringify(earlyRows.slice(1))).toContain("Early agent output");
  const legacyRows = deriveTimelineRows({ ...base, events: [events[6], earlyAgent[3]] });
  expect(legacyRows[0]).toMatchObject({ kind: "message", event: events[6] });
  expect(JSON.stringify(legacyRows.slice(1))).toContain("Early agent output");
});

test("completed work folds across plans while the latest run stays live", () => {
  const events: StintEvent[] = [
    { type: "thought", id: "first", text: "First" },
    { type: "plan", id: "plan", entries: [] },
    { type: "tool_call", toolCallId: "later", title: "New command", status: "in_progress" },
  ];
  const rows = deriveTimelineRows({ status: "running", waiting: false, finishing: false, events });
  expect(rows.map((row) => row.kind)).toEqual(["working", "work-toggle", "message", "work-live"]);
  expect(rows.filter((row) => row.kind === "working")).toHaveLength(1);
});

test("active turns compact completed runs and retain an expandable latest run", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "single", title: "One", status: "completed" },
    { type: "message", id: "first", text: "First" },
    { type: "tool_call", toolCallId: "a", kind: "execute", status: "completed" },
    { type: "tool_call", toolCallId: "b", kind: "read", status: "completed" },
    { type: "message", id: "second", text: "Second" },
    ...Array.from({ length: 600 }, (_, index) => ({
      type: "thought" as const,
      id: String(index),
      text: `Thinking ${index}`,
    })),
  ];
  const rows = deriveTimelineRows({ status: "running", waiting: false, finishing: false, events });
  expect(rows.map((row) => row.kind)).toEqual([
    "working",
    "work-single",
    "message",
    "work-toggle",
    "message",
    "work-live",
  ]);
  expect(rows.at(-1)).toMatchObject({
    events: expect.arrayContaining([expect.objectContaining({ id: "599" })]),
  });
});

test("working starts at the current turn boundary, never the old stint start", () => {
  const events: StintEvent[] = [
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:02Z" },
    { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:10Z" },
    { type: "developer_message", id: "r", text: "Continue", delivery: "queued" },
    { type: "conversation_state", state: "working", at: "2026-02-01T00:00:00Z" },
  ];
  const stint = {
    status: "running" as const,
    waiting: false,
    finishing: false,
    startedAt: "2025-01-01T00:00:00Z",
    events,
  };
  expect(deriveTimelineRows(stint).find((row) => row.kind === "working")).toEqual({
    kind: "working",
    startedAt: "2026-02-01T00:00:00Z",
  });
  expect(
    deriveTimelineRows({ ...stint, currentTurnStartedAt: "2026-02-01T00:00:30Z" }).find(
      (row) => row.kind === "working",
    ),
  ).toEqual({ kind: "working", startedAt: "2026-02-01T00:00:30Z" });
  expect(deriveTimelineRows({ ...stint, events: [] }).at(-1)).toEqual({
    kind: "working",
    startedAt: undefined,
  });
});

test("active turn begins with working after the delivered reply, before its work", () => {
  const events: StintEvent[] = [
    { type: "message", id: "agent-preparation-1", text: "Preparing" },
    { type: "thought", id: "old-thought", text: "Earlier work" },
    { type: "message", id: "old-answer", text: "Earlier answer" },
    { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:10Z" },
    { type: "developer_message", id: "reply", text: "Continue", delivery: "delivered" },
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:12Z" },
    { type: "thought", id: "new-thought", text: "Current work" },
    { type: "message", id: "new-answer", text: "Progress" },
    { type: "tool_call", toolCallId: "cmd", title: "pnpm test", status: "in_progress" },
  ];
  const live = deriveTimelineRows({ status: "running", waiting: false, finishing: false, events });
  expect(live.map((row) => row.kind)).toEqual([
    "worktree-setup",
    "turn-fold",
    "message",
    "message",
    "working",
    "work-toggle",
    "message",
    "work-live",
  ]);
  expect(live[3]).toMatchObject({ event: { id: "reply" } });
  expect(live[4]).toMatchObject({ startedAt: "2026-01-01T00:00:12Z" });
  const finished = deriveTimelineRows({
    ...base,
    events: [
      ...events,
      { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:30Z" },
    ],
  });
  expect(finished.map((row) => row.kind)).toEqual([
    "worktree-setup",
    "turn-fold",
    "message",
    "message",
    "turn-fold",
    "message",
    "turn-fold",
  ]);
});

test("first active turn starts after preparation and before its first work", () => {
  const events: StintEvent[] = [
    { type: "message", id: "agent-preparation-1", text: "Preparing" },
    { type: "conversation_state", state: "working" },
    { type: "thought", id: "thought", text: "Thinking" },
    { type: "tool_call", toolCallId: "cmd", title: "Run", status: "in_progress" },
  ];
  const rows = deriveTimelineRows({ status: "running", waiting: false, finishing: false, events });
  expect(rows.map((row) => row.kind)).toEqual(["worktree-setup", "working", "work-live"]);
});

test("a pending question keeps the working indicator", () => {
  const events = [
    {
      type: "question_request" as const,
      requestId: "q",
      message: "Choose",
      questions: [],
      schema: { type: "object", properties: {} },
    },
  ];
  for (const waiting of [false, true]) {
    const rows = deriveTimelineRows({
      events,
      status: "running",
      waiting,
      finishing: false,
      currentTurnStartedAt: "2026-01-01T00:00:00Z",
    });
    expect(rows[0]).toEqual({ kind: "working", startedAt: "2026-01-01T00:00:00Z" });
    expect(rows[1]).toMatchObject({ kind: "message", event: { type: "question_request" } });
  }
});

test("answering a question resumes the active turn indicator", () => {
  const events: StintEvent[] = [
    {
      type: "question_request",
      requestId: "q",
      message: "Choose",
      questions: [],
      schema: { type: "object", properties: {} },
    },
    { type: "question_answer", requestId: "q", answers: {}, outcome: "decline" },
  ];
  expect(
    deriveTimelineRows({ events, status: "running", waiting: false, finishing: false }).some(
      (row) => row.kind === "working",
    ),
  ).toBe(true);
});

test("finished turns keep permission outcomes outside folded plans and questions", () => {
  const events: StintEvent[] = [
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:03Z" },
    { type: "message", id: "mid", text: "Intermediate" },
    { type: "plan", id: "p", entries: [] },
    { type: "question_request", requestId: "q", message: "Choose", questions: [], schema: {} },
    { type: "question_answer", requestId: "q", answers: {}, outcome: "accept" },
    { type: "tool_call", toolCallId: "tool", kind: "execute" },
    {
      type: "permission_request",
      requestId: "approval",
      toolCallId: "tool",
      title: null,
      kind: null,
      automatic: false,
      options: [],
    },
    {
      type: "permission",
      requestId: "approval",
      toolCallId: "tool",
      title: null,
      kind: null,
      automatic: false,
      decision: { outcome: "cancelled" },
    },
    { type: "message", id: "final", text: "Final" },
    { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:13Z" },
    { type: "developer_message", id: "reply", text: "Next" },
    { type: "conversation_state", state: "working", at: "2026-01-01T00:00:20Z" },
    { type: "thought", id: "t", text: "Thinking" },
    { type: "message", id: "final2", text: "Second final" },
    { type: "conversation_state", state: "waiting", at: "2026-01-01T00:00:25Z" },
  ];
  const rows = deriveTimelineRows({ ...base, events });
  expect(rows.map((row) => row.kind)).toEqual([
    "message",
    "turn-fold",
    "message",
    "message",
    "turn-fold",
    "message",
  ]);
  expect(rows[0]).toMatchObject({ event: { text: "Intermediate" } });
  expect(rows[1]).toMatchObject({ duration: 10000, endedAt: expect.any(String) });
  expect(rows[4]).toMatchObject({ duration: 5000 });
  expect(JSON.stringify(rows[1])).toContain("question_answer");
  expect(rows[2]).toMatchObject({ event: { text: "Final" } });
});

test("pending question stays visible in an active turn and interrupted work folds", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "tool", kind: "execute" },
    { type: "question_request", requestId: "q", message: "Choose", questions: [], schema: {} },
    { type: "conversation_state", state: "waiting" },
  ];
  expect(
    deriveTimelineRows({ status: "running", waiting: true, finishing: false, events }).some(
      (row) => row.kind === "message" && row.event.type === "question_request",
    ),
  ).toBe(true);
  expect(
    deriveTimelineRows({ status: "interrupted", waiting: false, finishing: false, events })[0].kind,
  ).toBe("turn-fold");
});

test.each([false, true])(
  "pending permission keeps the elapsed row when waiting is %s",
  (waiting) => {
    const events: StintEvent[] = [
      {
        type: "permission_request",
        requestId: "p",
        toolCallId: "t",
        title: null,
        kind: null,
        automatic: false,
        options: [],
      },
    ];
    const rows = deriveTimelineRows({
      status: "running",
      waiting,
      finishing: false,
      events,
      currentTurnStartedAt: "2026-01-01T00:00:00Z",
    });
    expect(rows[0]).toEqual({ kind: "working", startedAt: "2026-01-01T00:00:00Z" });
    expect(rows[1]).toMatchObject({ kind: "message", event: { type: "permission_request" } });
  },
);

test("permission stays active until the selected answer is delivered", () => {
  const events: StintEvent[] = [
    {
      type: "permission_request",
      requestId: "p",
      attemptId: "a",
      toolCallId: "t",
      title: null,
      kind: null,
      automatic: false,
      options: [],
    },
    {
      type: "permission",
      requestId: "p",
      attemptId: "a",
      toolCallId: "t",
      title: null,
      kind: null,
      automatic: false,
      decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
    },
    { type: "conversation_state", state: "waiting" },
  ];
  const stint = { status: "running" as const, waiting: true, finishing: false, events };
  expect(deriveTimelineRows(stint)[0].kind).toBe("working");
  expect(
    deriveTimelineRows({
      ...stint,
      events: [
        ...events,
        { type: "permission_delivery", requestId: "p", attemptId: "a", outcome: "written" },
      ],
    }).some((row) => row.kind === "working"),
  ).toBe(false);
});

test("work groups expose summary, failure, expansion, and the live entry", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "a", kind: "execute", status: "completed" },
    { type: "tool_call", toolCallId: "b", kind: "read", status: "completed" },
    { type: "tool_call", toolCallId: "c", kind: "other", status: "failed" },
  ];
  const settled = deriveTimelineRows({ ...base, events });
  const fold = settled.find((row) => row.kind === "turn-fold");
  if (fold?.kind !== "turn-fold") throw new Error("missing fold");
  expect(fold.rows[0]).toMatchObject({
    kind: "work-toggle",
    groupId: "work-group:a",
    expanded: false,
    hasFailure: true,
    summary: {
      actions: [
        { kind: "execute", count: 1 },
        { kind: "read", count: 1 },
      ],
      remaining: 1,
      iconKind: "mixed",
    },
  });
  const expanded = deriveTimelineRows({ ...base, events }, new Set(["work-group:a"]));
  expect(expanded[0]).toMatchObject({ rows: [{ expanded: true }] });
  const liveEvents: StintEvent[] = [
    ...events,
    { type: "tool_call", toolCallId: "d", kind: "read", status: "in_progress" },
  ];
  const live = deriveTimelineRows({
    status: "running",
    waiting: false,
    finishing: false,
    events: liveEvents,
  });
  expect(live.find((row) => row.kind === "work-live")).toMatchObject({
    events: liveEvents,
    latestInProgress: liveEvents[3],
  });
  expect(deriveTimelineRows({ ...base, events: [events[0]] })[0]).toMatchObject({
    rows: [{ kind: "work-single" }],
  });
});

test("a pending permission follows the folded work group", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "a", kind: "execute" },
    { type: "tool_call", toolCallId: "b", kind: "read" },
    { type: "tool_call", toolCallId: "c", kind: "execute" },
    {
      type: "permission_request",
      requestId: "p",
      toolCallId: "c",
      title: null,
      kind: null,
      automatic: false,
      options: [],
    },
  ];
  const rows = deriveTimelineRows({ status: "running", waiting: true, finishing: false, events });
  expect(rows.map((row) => row.kind)).toEqual(["working", "work-toggle", "message"]);
  expect(rows[1]).toMatchObject({ events: events.slice(0, 2) });
});

test("answered permissions remain in the work run without a duplicate command", () => {
  const events: StintEvent[] = [
    { type: "tool_call", toolCallId: "a", kind: "execute", command: "echo a" },
    {
      type: "permission_request",
      requestId: "p",
      toolCallId: "a",
      title: null,
      kind: null,
      automatic: false,
      options: [],
    },
    {
      type: "permission",
      requestId: "p",
      toolCallId: "a",
      title: null,
      kind: null,
      automatic: false,
      decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
    },
    { type: "tool_call", toolCallId: "b", kind: "execute", command: "echo b" },
  ];
  const rows = deriveTimelineRows({ status: "running", waiting: false, finishing: false, events });
  const group = rows.find((row) => row.kind === "work-live");
  expect(group).toMatchObject({ events: [events[0], events[3]] });
  expect(JSON.stringify(rows).split("echo a")).toHaveLength(2);
});

test.each([
  ["failed", "completed", false, false],
  ["completed", "failed", false, true],
  ["completed", "failed", true, true],
] as const)(
  "last tool determines failure: %s then %s, trailing thought %s",
  (first, last, thought, expected) => {
    const events: StintEvent[] = [
      { type: "tool_call", toolCallId: "a", kind: "execute", status: first },
      { type: "tool_call", toolCallId: "b", kind: "execute", status: last },
      ...(thought ? [{ type: "thought" as const, id: "t", text: "Thinking" }] : []),
    ];
    expect(deriveTimelineRows({ ...base, events })[0]).toMatchObject({
      rows: [{ hasFailure: expected }],
    });
  },
);
