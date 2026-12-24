// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { createMemoryRepoFiles } from "./work-items.js";
import { indexProject } from "./project.js";
import {
  applyStintLogEntry,
  foldStintLog,
  isStintEvent,
  isStintLogEntry,
  indexStints,
  isCheckpointWarnings,
  isRiskyPaths,
  summarizeStint,
  type StintLogEntry,
  type StintLogEvent,
} from "./stints.js";

test("replayed attempts preserve a hidden work-group boundary", () => {
  const attempt = (id: string): StintLogEntry => ({
    type: "recovery",
    version: 1,
    at: "2026-12-03T00:00:00Z",
    kind: "attempt",
    attempt: { id, owner: { pid: 41, startedAt: "2026-12-03T00:00:00Z" }, pid: 42, marker: null },
  });
  const result = foldStintLog([started, attempt("first"), attempt("second")]);
  expect(result?.events).toEqual([{ type: "other", kind: "attempt_boundary", update: {} }]);
});

test("a fix stint retains its finding ids when its log is replayed and summarized", () => {
  const entry = JSON.parse(
    JSON.stringify({
      ...started,
      stint: { ...started.stint, kind: "fix", findingIds: ["review:1"] },
    }),
  );
  expect(isStintLogEntry(entry)).toBe(true);
  const stint = foldStintLog([entry]);
  expect(stint && summarizeStint(stint)).toMatchObject({ kind: "fix", findingIds: ["review:1"] });
  expect(isStintLogEntry({ ...entry, stint: { ...entry.stint, findingIds: [1] } })).toBe(false);
});

test("an interrupted log entry atomically restores waiting recovery state", () => {
  const entries: StintLogEntry[] = [
    started,
    {
      type: "recovery",
      version: 1,
      at: "2026-12-02T00:00:00Z",
      kind: "phase",
      attemptId: "attempt",
      progress: { phase: "work", reply: "reply" },
    },
    { type: "recovery", version: 1, at: "2026-12-02T00:00:01Z", kind: "interrupt_requested" },
    { type: "interrupted", at: "2026-12-02T00:00:02Z" },
  ];
  expect(entries.every(isStintLogEntry)).toBe(true);
  expect(foldStintLog(entries)).toMatchObject({
    waiting: true,
    turnStopped: true,
    recovery: { progress: { phase: "waiting", reply: undefined }, interruptRequestedAt: undefined },
  });
  expect(
    foldStintLog([
      ...entries,
      {
        type: "event",
        at: "2026-12-02T00:00:03Z",
        event: { type: "conversation_state", state: "working" },
      },
    ]),
  ).toMatchObject({ waiting: false, turnStopped: false });
});

test("stint log folding retains structured notes, old English and future message codes", () => {
  const entries = [
    {
      type: "event",
      at: "now",
      event: {
        type: "message",
        id: "setup",
        text: "Wrote workflow.yaml with the workflow, stage and Claude Code for this stage.\n",
        message: { code: "stream.wroteWorkflow", params: { agent: "Claude Code" } },
      },
    },
    { type: "event", at: "now", event: { type: "message", id: "old", text: "Old English note\n" } },
    {
      type: "event",
      at: "now",
      event: {
        type: "message",
        id: "future",
        text: "Future English note",
        message: { code: "stream.future" },
      },
    },
  ];
  const recorded = JSON.parse(JSON.stringify([started, ...entries]));
  expect(recorded.every(isStintLogEntry)).toBe(true);
  expect(foldStintLog(recorded)?.events).toEqual(
    entries.map(({ event, at }) => ({ ...event, at })),
  );
});

test("ended stint diagnostics retain message metadata in replay and summaries without annotating old logs", () => {
  const ended = {
    type: "ended",
    at: "now",
    status: "failed",
    error: "Agent ended the stint with stop reason: max_tokens.",
    errorMessage: { code: "stint.stopReason", params: { reason: "max_tokens" } },
    handoffError: "Handoff timed out.",
    handoffErrorMessage: { code: "stint.handoffTimeout" },
  };
  const entries = JSON.parse(JSON.stringify([started, ended]));
  expect(entries.every(isStintLogEntry)).toBe(true);
  const stint = foldStintLog(entries);
  expect(stint?.errorMessage).toEqual({
    code: "stint.stopReason",
    params: { reason: "max_tokens" },
  });
  expect(stint && summarizeStint(stint).handoffErrorMessage).toEqual({
    code: "stint.handoffTimeout",
  });
  expect(
    foldStintLog([
      started,
      { type: "ended", at: "now", status: "failed", error: "Handoff timed out." },
    ])?.errorMessage,
  ).toBeUndefined();
});

test("legacy disconnected preparation is localized on replay without changing other errors", () => {
  const ended = {
    type: "ended" as const,
    at: "now",
    status: "preparation-failed" as const,
    error: "Start connection closed during preparation.",
  };
  const stint = foldStintLog([started, ended]);
  expect(stint?.errorMessage).toEqual({ code: "agent.preparationConnectionClosed" });
  expect(
    foldStintLog([started, { ...ended, error: "Agent source must be selected before launch." }])
      ?.errorMessage,
  ).toEqual({ code: "agent.preparationSourceRequired" });
  expect(stint && summarizeStint(stint).errorMessage).toEqual({
    code: "agent.preparationConnectionClosed",
  });
  expect(
    foldStintLog([started, { ...ended, error: "Unknown failure" }])?.errorMessage,
  ).toBeUndefined();
});

test("checkpoint warnings validate as metadata and survive folding and summaries", () => {
  const warnings = [{ path: ".env", reasons: ["likely-secret"], excluded: true }];
  expect(isCheckpointWarnings(warnings)).toBe(true);
  const ended: StintLogEntry = {
    type: "ended",
    at: "2026-10-09T10:10:00Z",
    status: "finished",
    checkpointWarnings: [{ path: ".env", reasons: ["likely-secret"], excluded: true }],
  };
  expect(isStintLogEntry(ended)).toBe(true);
  const stint = foldStintLog([started, ended]);
  expect(stint?.checkpointWarnings).toEqual(warnings);
  expect(stint && summarizeStint(stint).checkpointWarnings).toEqual(warnings);
  for (const warning of [
    { ...warnings[0], path: "../outside" },
    { ...warnings[0], path: "/outside" },
    { ...warnings[0], reasons: ["unknown"] },
    { ...warnings[0], reasons: [["likely-secret"]] },
    { ...warnings[0], reasons: [] },
    { ...warnings[0], excluded: false },
    { ...warnings[0], contents: "Must not be logged" },
  ])
    expect(isStintLogEntry({ ...ended, checkpointWarnings: [warning] })).toBe(false);
});

test("committed warnings preserve commit identities, with no arbitrary content fields", () => {
  const warning = {
    path: ".env",
    reasons: ["likely-secret"],
    excluded: false,
    committed: true,
    commits: ["a".repeat(40)],
  };
  expect(isCheckpointWarnings([warning])).toBe(true);
  expect(
    isRiskyPaths([{ path: warning.path, reasons: warning.reasons, blob: "b".repeat(40) }]),
  ).toBe(true);
  for (const invalid of [
    { ...warning, committed: false },
    { ...warning, commits: [] },
    { ...warning, commits: ["not-a-commit"] },
    { ...warning, contents: "Never disclose" },
    { ...warning, path: "/outside" },
    { ...warning, excluded: true },
  ])
    expect(isCheckpointWarnings([invalid])).toBe(false);
  expect(
    isRiskyPaths([
      {
        path: warning.path,
        reasons: warning.reasons,
        blob: "b".repeat(40),
        contents: "Never disclose",
      },
    ]),
  ).toBe(false);
  const entry = {
    type: "ended",
    at: "2026-10-09T10:10:00Z",
    status: "finished",
    checkpointWarnings: [warning],
  };
  expect(isStintLogEntry(entry)).toBe(true);
  const stint = foldStintLog([started, entry as StintLogEntry]);
  expect(stint && summarizeStint(stint).checkpointWarnings).toEqual([warning]);
});

const started: Extract<StintLogEntry, { type: "started" }> = {
  type: "started",
  at: "2026-10-09T10:00:00Z",
  stint: {
    id: "first",
    workItem: "board",
    stage: "implement",
    ticket: 1,
    agent: "codex",
    worktree: { path: "/project-worktrees/board", branch: "stintwork/board" },
    baseCommit: "base",
    brief: {
      skill: null,
      pointers: [],
      lastHandoff: null,
      changedPaths: [],
      prompt: "Read the ticket",
    },
  },
};
const events: StintLogEntry[] = [
  {
    type: "event",
    at: "2026-10-09T10:00:01Z",
    event: { type: "message_delta", id: "1", text: "Hello " },
  },
  {
    type: "event",
    at: "2026-10-09T10:00:02Z",
    event: { type: "message_delta", id: "1", text: "world" },
  },
  {
    type: "event",
    at: "2026-10-09T10:00:03Z",
    event: { type: "other", kind: "plan", update: { entries: [] } },
  },
];

test.each([
  { commit: "reviewed", findings: [] },
  {
    commit: "reviewed",
    findings: [
      {
        id: "first:1",
        axis: "Standards",
        severity: "major",
        path: "src/file.ts",
        line: 2,
        title: "Input",
        body: "Validate input.",
      },
    ],
  },
  { commit: "reviewed", findings: null, error: "Malformed reply", rawReply: "Raw text" },
])("findings survive log folding, summaries and snapshot indexing: %j", (findings) => {
  const entries = [started, { type: "ended", at: started.at, status: "finished", findings }];
  expect(entries.every(isStintLogEntry)).toBe(true);
  const stint = foldStintLog(entries as StintLogEntry[]);
  expect(stint?.findings).toEqual(findings);
  expect(summarizeStint(stint as NonNullable<typeof stint>).findings).toEqual(findings);
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/board/spec.md": "# Board",
      ".stintwork/local/stints/first.jsonl": entries
        .map((entry) => JSON.stringify(entry))
        .join("\n"),
    }),
    { name: "Test" },
  );
  expect(snapshot.warnings).toEqual([]);
  expect(snapshot.workItems[0].stints[0].findings).toEqual(findings);
});

test.each([
  { commit: "reviewed", findings: null },
  { commit: "reviewed", findings: [], error: "Contradictory" },
  { commit: "", findings: [] },
  { commit: "reviewed", findings: null, error: "Malformed", rawReply: 12 },
  {
    commit: "reviewed",
    findings: [
      {
        id: "bad",
        axis: "Standards",
        severity: ["major"],
        path: "file",
        line: 1,
        title: "Input",
        body: "Input",
      },
    ],
  },
  {
    commit: "reviewed",
    findings: [
      {
        id: "bad",
        axis: "Standards",
        severity: "major",
        path: "file",
        line: -1,
        title: "Input",
        body: "Input",
      },
    ],
  },
])("invalid finding evidence is rejected at the log boundary: %j", (findings) => {
  expect(isStintLogEntry({ type: "ended", at: started.at, status: "finished", findings })).toBe(
    false,
  );
});

test("plans, partial tool updates and file edits fold to latest state without losing fields or mutating the log", () => {
  const rich: StintLogEvent[] = [
    {
      type: "plan",
      id: "plan",
      entries: [{ content: "Read", priority: "high", status: "pending" }],
    },
    {
      type: "tool_call",
      toolCallId: "read",
      at: "2026-10-09T10:00:00Z",
      title: "Read ticket",
      kind: "read",
      status: "in_progress",
      content: [{ type: "text", text: "old output" }],
      locations: [{ path: "/ticket", line: 1 }],
    },
    { type: "file_edit", toolCallId: "edit", path: "/file", oldText: "old", newText: "draft" },
    {
      type: "plan",
      id: "plan",
      entries: [{ content: "Read", priority: "high", status: "completed" }],
    },
    {
      type: "tool_call_update",
      toolCallId: "read",
      status: "completed",
      content: [{ type: "text", text: "new output" }],
      output: "Done",
    },
    { type: "file_edit", toolCallId: "edit", path: "/file", newText: "final" },
    { type: "tool_call_update", toolCallId: "early", status: "in_progress" },
    { type: "tool_call", toolCallId: "early", title: "Started after update", kind: "search" },
    { type: "tool_call_update", toolCallId: "read", locations: [], content: [] },
    { type: "plan", id: "second-plan", entries: [] },
  ];
  const entries: StintLogEntry[] = rich.map((event) => ({ type: "event", at: started.at, event }));
  const original = structuredClone(entries);
  expect(entries.every(isStintLogEntry)).toBe(true);
  expect(isStintEvent(rich[4])).toBe(false);
  const stint = foldStintLog([started, ...entries]);
  expect(stint?.events).toEqual([
    {
      type: "plan",
      id: "plan",
      entries: [{ content: "Read", priority: "high", status: "completed" }],
    },
    {
      type: "tool_call",
      toolCallId: "read",
      at: "2026-10-09T10:00:00Z",
      title: "Read ticket",
      kind: "read",
      status: "completed",
      content: [],
      locations: [],
      output: "Done",
    },
    { type: "file_edit", toolCallId: "edit", path: "/file", oldText: "old", newText: "final" },
    {
      type: "tool_call",
      toolCallId: "early",
      at: "2026-10-09T10:00:00Z",
      status: "in_progress",
      title: "Started after update",
      kind: "search",
    },
    { type: "plan", id: "second-plan", entries: [] },
  ]);
  expect(stint?.events.every(isStintEvent)).toBe(true);
  expect(entries).toEqual(original);
});

test.each([
  {
    type: "plan",
    id: "plan",
    entries: [{ content: "Read", priority: "high", status: "invented" }],
  },
  { type: "tool_call_update", toolCallId: "tool", title: null },
  { type: "tool_call", toolCallId: "tool", content: [{ type: "text", text: 1 }] },
  { type: "tool_call", toolCallId: "tool", locations: [{ path: "/file", line: -1 }] },
  { type: "file_edit", toolCallId: "tool", path: 1 },
  {
    type: "permission_request",
    requestId: "request",
    toolCallId: "tool",
    title: null,
    kind: null,
    automatic: false,
    options: [{ optionId: "allow", name: 1, kind: "allow_once" }],
  },
])("invalid rich log entries are rejected: $type", (event) => {
  expect(isStintLogEntry({ type: "event", at: started.at, event })).toBe(false);
});

test("permission requests retain real options and decisions correlate by request ID", () => {
  const request: StintLogEvent = {
    type: "permission_request",
    requestId: "one",
    toolCallId: "git",
    title: "git add",
    kind: "execute",
    automatic: false,
    options: [
      {
        optionId: "cancel",
        name: "No, and tell Codex what to do differently",
        kind: "reject_once",
      },
    ],
  };
  const decision: StintLogEvent = {
    type: "permission",
    requestId: "one",
    toolCallId: "git",
    title: "git add",
    kind: "execute",
    automatic: false,
    decision: { outcome: "selected", optionId: "cancel", kind: "reject_once" },
  };
  const entries: StintLogEntry[] = [request, decision].map((event) => ({
    type: "event",
    at: started.at,
    event,
  }));
  expect(entries.every(isStintLogEntry)).toBe(true);
  expect(foldStintLog([started, ...entries])?.events).toEqual([
    { ...request, raisedAt: started.at },
    decision,
  ]);
});

test.each(["message", "thought"] as const)(
  "N %s chunks occupy N small log entries and fold to full text",
  (type) => {
    const count = 200;
    const entries: StintLogEntry[] = Array.from({ length: count }, () => ({
      type: "event",
      at: started.at,
      event: {
        type: type === "message" ? "message_delta" : "thought_delta",
        id: "1",
        text: "chunk ",
      },
    }));
    expect(entries).toHaveLength(count);
    expect(
      entries.every((entry) => isStintLogEntry(entry) && JSON.stringify(entry).length < 130),
    ).toBe(true);
    expect(foldStintLog([started, ...entries])?.events).toEqual([
      {
        type,
        id: "1",
        text: "chunk ".repeat(count),
        ...(type === "message" ? { at: started.at } : {}),
      },
    ]);
    expect(isStintEvent(entries[0].type === "event" && entries[0].event)).toBe(false);
  },
);

test("existing cumulative logs remain readable without doubling text", () => {
  expect(
    foldStintLog([
      started,
      ...["Hello ", "Hello world"].map(
        (text): StintLogEntry => ({
          type: "event",
          at: started.at,
          event: { type: "message", id: "1", text },
        }),
      ),
    ])?.events,
  ).toEqual([{ type: "message", id: "1", text: "Hello world", at: started.at }]);
});

test("deltas concatenate by kind and ID, retaining the original event order", () => {
  const entries: StintLogEntry[] = [
    { type: "event", at: started.at, event: { type: "message_delta", id: "1", text: "Hello " } },
    { type: "event", at: started.at, event: { type: "thought_delta", id: "1", text: "Thinking" } },
    { type: "event", at: started.at, event: { type: "message_delta", id: "2", text: "Other" } },
    { type: "event", at: started.at, event: { type: "message_delta", id: "1", text: "world" } },
    { type: "event", at: started.at, event: { type: "thought_delta", id: "1", text: " more" } },
  ];
  expect(foldStintLog([started, ...entries])?.events).toEqual([
    { type: "message", id: "1", text: "Hello world", at: started.at },
    { type: "thought", id: "1", text: "Thinking more" },
    { type: "message", id: "2", text: "Other", at: started.at },
  ]);
});

test("permission decisions validate and fold as distinct events", () => {
  const event = {
    type: "permission" as const,
    toolCallId: "git",
    title: "git add",
    kind: "execute",
    automatic: true,
    decision: { outcome: "selected" as const, optionId: "reject", kind: "reject_once" },
  };
  const entry: StintLogEntry = { type: "event", at: started.at, event };
  expect(isStintEvent(event)).toBe(true);
  expect(isStintLogEntry(entry)).toBe(true);
  expect(
    isStintLogEntry({ ...entry, event: { ...event, decision: { outcome: "selected" } } }),
  ).toBe(false);
  expect(isStintLogEntry({ ...entry, event: { type: "message_delta", id: "1", text: 1 } })).toBe(
    false,
  );
  expect(foldStintLog([started, entry, entry])?.events).toEqual([event, event]);
});

test("a started log folds to a running stint with the exact brief and base", () => {
  expect(foldStintLog([])).toBeNull();
  expect(foldStintLog(events)).toBeNull();
  expect(foldStintLog([started])).toMatchObject({
    ...started.stint,
    startedAt: started.at,
    endedAt: null,
    status: "running",
    events: [],
  });
});

test.each(["finished", "stopped", "failed", "interrupted"] as const)(
  "folds %s with times and merged messages without mutating input",
  (status) => {
    const input: StintLogEntry[] = [
      started,
      ...events,
      {
        type: "ended",
        at: "2026-10-09T10:01:00Z",
        status,
        error: status === "failed" ? "Agent crashed" : undefined,
      },
    ];
    const original = structuredClone(input);
    const stint = foldStintLog(input);
    expect(stint).toMatchObject({
      status,
      startedAt: started.at,
      endedAt: "2026-10-09T10:01:00Z",
      events: [
        { type: "message", id: "1", text: "Hello world" },
        { type: "other", kind: "plan", update: { entries: [] } },
      ],
    });
    expect(input).toEqual(original);
    expect(applyStintLogEntry(stint, events[0])).toEqual(stint);
  },
);

test("project history and active stint come only from local logs; malformed lines warn", () => {
  const files = createMemoryRepoFiles({
    ".scratch/board/spec.md": "# Board",
    ".stintwork/local/stints/first.jsonl": `${[started, ...events].map((entry) => JSON.stringify(entry)).join("\n")}\n{partial`,
    ".stintwork/local/stints/older.jsonl": [
      { ...started, at: "2026-10-08T10:00:00Z", stint: { ...started.stint, id: "older" } },
      { type: "ended", at: "2026-10-08T10:01:00Z", status: "finished" },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n"),
  });
  const snapshot = indexProject(files, { name: "Board" });
  expect(snapshot.workItems[0].stints.map(({ id, status }) => ({ id, status }))).toEqual([
    { id: "first", status: "running" },
    { id: "older", status: "finished" },
  ]);
  expect(snapshot.workItems[0].activeStint?.events).toHaveLength(2);
  expect(snapshot.workItems[0].stints[0]).not.toHaveProperty("brief");
  expect(snapshot.warnings).toEqual([
    { path: ".stintwork/local/stints/first.jsonl", message: "Invalid stint log entry; skipped" },
  ]);
});

test.each([
  null,
  {
    stint: "first",
    agent: "codex",
    stoppedAt: "Code written",
    unresolved: "Checks",
    nextStep: "Review",
  },
])("ended entries preserve checkpoint and handoff in folded history (%j)", (handoff) => {
  const ended: StintLogEntry = {
    type: "ended",
    at: "2026-10-09T10:01:00Z",
    status: "finished",
    checkpointCommit: "checkpoint",
    handoff,
  };
  expect(isStintLogEntry(ended)).toBe(true);
  const log = [started, ended];
  expect(foldStintLog(log)).toMatchObject({ checkpointCommit: "checkpoint", handoff });
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/board/spec.md": "# Board",
      ".stintwork/local/stints/first.jsonl": log.map((entry) => JSON.stringify(entry)).join("\n"),
    }),
    { name: "Board" },
  );
  expect(snapshot.workItems[0].stints[0]).toMatchObject({
    checkpointCommit: "checkpoint",
    handoff,
  });
  expect(isStintLogEntry({ ...ended, handoff: { stoppedAt: "Incomplete" } })).toBe(false);
  expect(isStintLogEntry({ ...ended, checkpointCommit: 42 })).toBe(false);
});

test("optional handoff errors survive log indexing and summaries; older logs still work", () => {
  const ended: StintLogEntry = {
    type: "ended",
    at: "2026-10-09T10:01:00Z",
    status: "stopped",
    handoff: null,
    handoffError: "Agent was still settling the cancelled patch.",
  };
  expect(isStintLogEntry(ended)).toBe(true);
  expect(isStintLogEntry({ ...ended, handoffError: 42 })).toBe(false);
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/board/spec.md": "# Board",
      ".stintwork/local/stints/first.jsonl": [started, ended]
        .map((entry) => JSON.stringify(entry))
        .join("\n"),
    }),
    { name: "Board" },
  );
  expect(snapshot.warnings).toEqual([]);
  expect(snapshot.workItems[0].stints[0]).toMatchObject({ handoffError: ended.handoffError });
  const legacy = foldStintLog([started, { type: "ended", at: ended.at, status: "stopped" }]);
  expect(legacy).not.toBeNull();
  if (!legacy) throw new Error("Legacy stint log was not folded.");
  expect(summarizeStint(legacy)).not.toHaveProperty("handoffError");
});

test("versioned recovery records validate, fold and summarize without changing the original start", () => {
  const at = "2026-10-26T12:00:00Z";
  const entries: StintLogEntry[] = [
    {
      type: "recovery",
      version: 1,
      at,
      kind: "launch",
      launch: {
        agent: "codex",
        source: "installed",
        reason: "compatible",
        executable: { path: "/bin/codex", version: "0.163.0", identity: "file-identity" },
        adapterEntry: "/cache/adapter.js",
        adapterVersion: "2.1.1",
        cacheKey: "a".repeat(64),
        lockDigest: "b".repeat(64),
        host: { os: "darwin", arch: "arm64", libc: "none", node: "22", abi: "127" },
        permissionLevel: "ask",
      },
    },
    {
      type: "recovery",
      version: 1,
      at,
      kind: "attempt",
      attempt: {
        id: "unique-attempt",
        pid: 42,
        marker: "stintwork-unique-attempt",
        owner: { pid: 41, startedAt: at },
      },
    },
    {
      type: "recovery",
      version: 1,
      at,
      kind: "session",
      attemptId: "unique-attempt",
      sessionId: "actual-acp-id",
    },
    {
      type: "recovery",
      version: 1,
      at,
      kind: "phase",
      attemptId: "unique-attempt",
      progress: {
        phase: "findings",
        stopReason: "end_turn",
        handoff: {
          stint: "first",
          agent: "codex",
          stoppedAt: "Work saved",
          unresolved: "None",
          nextStep: "Review",
        },
      },
    },
    {
      type: "recovery",
      version: 1,
      at,
      kind: "phase",
      attemptId: "unique-attempt",
      progress: {
        phase: "finalization",
        stopReason: "end_turn",
        findings: { commit: "original-reviewed-commit", findings: [] },
      },
    },
    { type: "recovery", version: 1, at, kind: "stop_requested" },
  ];
  const selected = entries[0];
  if (selected.type !== "recovery" || selected.kind !== "launch")
    throw new Error("Expected launch fixture");
  for (const launch of [
    { ...selected.launch, source: "pending" },
    { ...selected.launch, reason: "unknown" },
    { ...selected.launch, executable: { ...selected.launch.executable, path: "relative" } },
    { ...selected.launch, executable: { ...selected.launch.executable, identity: "" } },
    { ...selected.launch, executable: { ...selected.launch.executable, env: {} } },
    { ...selected.launch, host: { ...selected.launch.host, abi: "" } },
    { ...selected.launch, host: { ...selected.launch.host, credentials: "no" } },
    { ...selected.launch, lockDigest: "not-a-digest" },
    { ...selected.launch, permissionLevel: "root" },
  ])
    expect(isStintLogEntry({ ...selected, launch })).toBe(false);
  expect(
    isStintLogEntry({
      type: "recovery",
      version: 1,
      at,
      kind: "attempt",
      attempt: {
        id: "unique",
        pid: 42,
        owner: { pid: 41, startedAt: at },
        marker: "stintwork-unrelated",
      },
    }),
  ).toBe(false);
  expect(entries.every(isStintLogEntry)).toBe(true);
  const stint = foldStintLog([started, ...JSON.parse(JSON.stringify(entries))]);
  expect(stint).toMatchObject({
    ...started.stint,
    status: "running",
    handoff: { stoppedAt: "Work saved" },
    findings: { commit: "original-reviewed-commit" },
    recovery: {
      version: 1,
      launch: { source: "installed", permissionLevel: "ask" },
      sessionId: "actual-acp-id",
      attempt: { id: "unique-attempt", pid: 42 },
      stopRequestedAt: at,
      progress: { phase: "finalization" },
    },
  });
  expect(stint && summarizeStint(stint).recovery).toEqual(stint?.recovery);
  const terminal = foldStintLog([started, ...entries, { type: "ended", at, status: "finished" }]);
  expect(applyStintLogEntry(terminal, entries[2])).toBe(terminal);
  expect(foldStintLog([started])?.recovery).toBeUndefined();
  expect(foldStintLog([entries[2]])).toBeNull();
});

test("invalid recovery metadata is warned and skipped while legacy history stays readable", () => {
  const base = {
    type: "recovery",
    version: 1,
    at: "2026-10-26T12:00:00Z",
    kind: "session",
    attemptId: "attempt",
    sessionId: "session",
  };
  for (const entry of [
    { ...base, version: 2 },
    { ...base, at: "bad-date" },
    { ...base, sessionId: "" },
    { ...base, attemptId: null },
    { ...base, env: { TOKEN: "must not persist" } },
    { ...base, kind: "attempt", attempt: { id: "attempt", pid: 42 } },
    { ...base, kind: "phase", progress: { phase: "unknown" } },
    { ...base, kind: "launch", launch: { agent: "codex" } },
  ])
    expect(isStintLogEntry(entry)).toBe(false);
  const result = indexProject(
    createMemoryRepoFiles({
      ".scratch/board/spec.md": "# Board",
      ".stintwork/local/stints/first.jsonl": [
        started,
        { ...base, version: 999 },
        { type: "ended", at: base.at, status: "interrupted" },
      ]
        .map((entry) => JSON.stringify(entry))
        .join("\n"),
    }),
    { name: "Board" },
  );
  expect(result.workItems[0].stints[0]).toMatchObject({ status: "interrupted" });
  expect(result.workItems[0].stints[0]).not.toHaveProperty("recovery");
  expect(result.warnings).toContainEqual(
    expect.objectContaining({ message: "Invalid stint log entry; skipped" }),
  );
});

test("recovery setup/outcome state validates and reaches summaries without reopening terminal history", () => {
  const entries = (["resuming", "resumed", "fallback"] as const).map((state) => ({
    type: "recovery" as const,
    version: 1 as const,
    at: "2026-10-26T12:00:00Z",
    kind: "resume" as const,
    state,
    ...(state === "fallback" ? { reason: "Session not found" } : {}),
  }));
  for (const entry of entries) expect(isStintLogEntry(entry)).toBe(true);
  expect(isStintLogEntry({ ...entries[0], state: "retrying" })).toBe(false);
  expect(isStintLogEntry({ ...entries[2], reason: "" })).toBe(false);
  const stint = foldStintLog([started, ...entries]);
  expect(stint?.recovery).toEqual({ version: 1, state: "fallback", reason: "Session not found" });
  expect(stint && summarizeStint(stint).recovery).toEqual(stint?.recovery);
  const ended = {
    type: "ended" as const,
    at: entries[0].at,
    status: "interrupted" as const,
    handoff: null,
  };
  expect(foldStintLog([started, ...entries, ended, entries[0]])).toEqual(
    foldStintLog([started, ...entries, ended]),
  );
});

test("logs without a usable start remain warnings rather than invented stints", () => {
  const path = ".stintwork/local/stints/missing-start.jsonl";
  const result = indexStints(
    createMemoryRepoFiles({
      [path]: JSON.stringify({
        type: "event",
        at: "now",
        event: { type: "message", id: "1", text: "Readable orphan output" },
      }),
    }),
  );
  expect(result).toEqual({
    stints: [],
    warnings: [{ path, message: "Stint log has no usable start; skipped" }],
  });
});

test("suspension and native attempt identities survive log validation while malformed ownership is rejected", () => {
  const at = "2026-10-26T12:00:00Z";
  const attempt = {
    id: "owned",
    pid: 42,
    marker: "stintwork-owned",
    identity: "501:Mon Oct 26 12:00:00 2026",
    processGroup: true,
    owner: { pid: 41, startedAt: at, identity: "501:Mon Oct 26 11:00:00 2026" },
  };
  const entry = {
    type: "recovery" as const,
    version: 1 as const,
    at,
    kind: "attempt" as const,
    attempt,
  };
  expect(isStintLogEntry(entry)).toBe(true);
  for (const invalid of [
    { ...attempt, identity: "" },
    { ...attempt, processGroup: "yes" },
    { ...attempt, owner: { ...attempt.owner, identity: 3 } },
  ])
    expect(isStintLogEntry({ ...entry, attempt: invalid })).toBe(false);
  const suspension: StintLogEntry = {
    type: "recovery",
    version: 1,
    at,
    kind: "resume",
    state: "suspended",
  };
  const stint = foldStintLog([started, entry, suspension]);
  expect(stint).toMatchObject({
    status: "running",
    endedAt: null,
    checkpointCommit: null,
    recovery: { state: "suspended", attempt },
  });
  expect(stint && summarizeStint(stint).recovery).toEqual(stint?.recovery);
  const terminal = foldStintLog([started, { type: "ended", at, status: "finished" }, suspension]);
  expect(terminal).toMatchObject({ status: "finished" });
  expect(terminal?.recovery).toBeUndefined();
});

test("attempt cleanup proof validates without changing recovery state or saved finalization", () => {
  const cleanup = {
    type: "recovery",
    version: 1,
    at: "2026-10-26T12:00:00Z",
    kind: "cleanup",
    attemptId: "owned",
  };
  expect(isStintLogEntry(cleanup)).toBe(true);
  for (const attemptId of ["", " ", null, 42, "bad\0id"])
    expect(isStintLogEntry({ ...cleanup, attemptId })).toBe(false);
  expect(isStintLogEntry({ ...cleanup, pid: 42 })).toBe(false);
  if (!isStintLogEntry(cleanup)) throw new Error("Expected cleanup entry");
  const entries: StintLogEntry[] = [
    started,
    {
      type: "recovery",
      version: 1,
      at: cleanup.at,
      kind: "resume",
      state: "fallback",
      reason: "Load failed",
    },
    {
      type: "recovery",
      version: 1,
      at: cleanup.at,
      kind: "phase",
      attemptId: "owned",
      progress: { phase: "finalization", status: "interrupted" },
    },
  ];
  expect(foldStintLog([...entries, cleanup])).toEqual(foldStintLog(entries));
});

test("conversation state keeps its log timestamp for turn duration in replay", () => {
  const stint = foldStintLog([
    started,
    {
      type: "event",
      at: "2026-01-01T00:00:14Z",
      event: { type: "conversation_state", state: "waiting" },
    },
  ]);
  expect(stint?.events).toContainEqual({
    type: "conversation_state",
    state: "waiting",
    at: "2026-01-01T00:00:14Z",
  });
  expect(isStintEvent({ type: "conversation_state", state: "waiting", at: 42 })).toBe(false);
});

test("preparation timing uses the first work phase or agent event, in live and replay", () => {
  const preparation: StintLogEntry = {
    type: "event",
    at: "2026-01-01T00:00:05Z",
    event: { type: "message", id: "setup-1", text: "Preparing" },
  };
  const work: StintLogEntry = {
    type: "recovery",
    version: 1,
    at: "2026-01-01T00:00:14Z",
    kind: "phase",
    attemptId: "attempt",
    progress: { phase: "work" },
  };
  const output: StintLogEntry = {
    type: "event",
    at: "2026-01-01T00:00:17Z",
    event: { type: "message_delta", id: "agent", text: "Hello" },
  };
  const initial = applyStintLogEntry(null, started);
  const prepared = applyStintLogEntry(initial, preparation);
  expect(prepared?.firstAgentTurnAt).toBeUndefined();
  const startedWork = applyStintLogEntry(prepared, work);
  expect(startedWork?.firstAgentTurnAt).toBe(work.at);
  expect(applyStintLogEntry(startedWork, output)?.firstAgentTurnAt).toBe(work.at);
  expect(foldStintLog([started, preparation, work, output])?.firstAgentTurnAt).toBe(work.at);
  expect(foldStintLog([started, preparation, output])?.firstAgentTurnAt).toBe(output.at);
});

test.each([
  ["Finished.", "None", "Review."],
  ["已完成。", "需确认范围。", "检查结果。"],
])(
  "old and new handoff logs preserve machine headings and content",
  (stoppedAt, unresolved, nextStep) => {
    const handoff = { stint: "first", agent: "codex", stoppedAt, unresolved, nextStep };
    const text = `## Where I stopped\n${stoppedAt}\n## Unresolved\n${unresolved}\n## Suggested next\n${nextStep}`;
    const event: StintLogEntry = {
      type: "event",
      at: "2026-10-09T10:01:00Z",
      event: { type: "message", id: "handoff", text },
    };
    const ended: StintLogEntry = {
      type: "ended",
      at: "2026-10-09T10:01:01Z",
      status: "finished",
      checkpointCommit: "checkpoint",
      handoff,
    };
    expect(isStintLogEntry(event)).toBe(true);
    const saved = foldStintLog(JSON.parse(JSON.stringify([started, event, ended])));
    expect(saved?.handoff).toEqual(handoff);
    expect(saved?.events).toContainEqual({ type: "message", id: "handoff", text, at: event.at });
  },
);

test("message chunk timestamps track the last update in live and replay", () => {
  const entries: StintLogEntry[] = [
    {
      type: "event",
      at: "2026-10-09T10:00:01Z",
      event: { type: "message_delta", id: "1", text: "Hello " },
    },
    {
      type: "event",
      at: "2026-10-09T10:00:02Z",
      event: { type: "message_delta", id: "1", text: "world" },
    },
  ];
  const initial = applyStintLogEntry(null, started);
  const live = entries.reduce(applyStintLogEntry, initial);
  const replay = foldStintLog([started, ...entries]);
  expect(live?.events).toEqual([
    { type: "message", id: "1", text: "Hello world", at: "2026-10-09T10:00:02Z" },
  ]);
  expect(replay?.events).toEqual(live?.events);
});

test("a started log retains and validates its approval cause", () => {
  if (started.type !== "started") throw new Error("Expected started fixture");
  const entry = {
    ...started,
    stint: { ...started.stint, cause: { stage: "clarify", commit: "abc" } },
  };
  expect(isStintLogEntry(entry)).toBe(true);
  expect(foldStintLog([entry])?.cause).toEqual({ stage: "clarify", commit: "abc" });
  const fallback = {
    ...entry,
    stint: { ...entry.stint, cause: { ...entry.stint.cause, modelFallback: "old", model: "new" } },
  };
  expect(isStintLogEntry(fallback)).toBe(true);
  expect(foldStintLog([fallback])?.cause).toEqual({
    stage: "clarify",
    commit: "abc",
    modelFallback: "old",
    model: "new",
  });
  expect(
    isStintLogEntry({
      ...fallback,
      stint: { ...fallback.stint, cause: { ...fallback.stint.cause, model: 4 } },
    }),
  ).toBe(false);
  expect(
    isStintLogEntry({ ...entry, stint: { ...entry.stint, cause: { stage: "clarify" } } }),
  ).toBe(false);
});

test("a creation cause survives replay and rejects invalid values", () => {
  if (started.type !== "started") throw new Error("Expected started fixture");
  const entry = {
    ...started,
    stint: { ...started.stint, cause: { stage: "clarify", commit: "abc", create: true as const } },
  };
  expect(isStintLogEntry(entry)).toBe(true);
  expect(foldStintLog([entry])?.cause).toEqual({ stage: "clarify", commit: "abc", create: true });
  expect(
    isStintLogEntry({
      ...entry,
      stint: { ...entry.stint, cause: { ...entry.stint.cause, create: false } },
    }),
  ).toBe(false);
});

test("tool timestamps survive replay and live projection", () => {
  const entries: StintLogEntry[] = [
    {
      type: "event",
      at: "2026-10-09T10:00:01Z",
      event: { type: "tool_call", toolCallId: "cmd", kind: "execute" },
    },
    {
      type: "event",
      at: "2026-10-09T10:00:02Z",
      event: { type: "tool_call_update", toolCallId: "cmd", status: "completed" },
    },
  ];
  const live = entries.reduce(applyStintLogEntry, applyStintLogEntry(null, started));
  expect(live?.events).toMatchObject([{ type: "tool_call", at: entries[1].at }]);
  expect(foldStintLog([started, ...entries])?.events).toEqual(live?.events);
});

test("merge conflict causes are valid only for fix stints", () => {
  const cause = {
    stage: "review",
    commit: "base",
    reviewNote: "note",
    mergeConflicts: { mainBranch: "main", mainCommit: "a".repeat(40), paths: ["file"] },
  };
  const entry = { ...started, stint: { ...started.stint, kind: "fix", cause } };
  expect(isStintLogEntry(entry)).toBe(true);
  expect(isStintLogEntry({ ...entry, stint: { ...entry.stint, findingIds: [] } })).toBe(true);
  expect(isStintLogEntry({ ...entry, stint: { ...entry.stint, findingIds: ["finding"] } })).toBe(
    false,
  );
  for (const mergeConflicts of [
    { ...cause.mergeConflicts, mainCommit: "bad" },
    { ...cause.mergeConflicts, paths: [] },
    { ...cause.mergeConflicts, paths: [""] },
  ])
    expect(
      isStintLogEntry({ ...entry, stint: { ...entry.stint, cause: { ...cause, mergeConflicts } } }),
    ).toBe(false);
  expect(isStintLogEntry({ ...entry, stint: { ...entry.stint, kind: "review" } })).toBe(false);
  expect(
    isStintLogEntry({ ...entry, stint: { ...entry.stint, cause: { ...cause, automaticFix: {} } } }),
  ).toBe(false);
});

test("only a finished ticket awaiting merge accepts one merge result on replay", () => {
  const at = "2026-10-09T10:01:00Z";
  const ended: StintLogEntry = {
    type: "ended",
    at,
    status: "finished",
    handoff: null,
    checkpointCommit: "b".repeat(40),
    awaitingMerge: true,
  };
  const verified: StintLogEntry = {
    type: "ticket_merge",
    at,
    result: { state: "verified", before: "a".repeat(40), commit: "c".repeat(40) },
  };
  const blocked: StintLogEntry = {
    type: "ticket_merge",
    at,
    result: { state: "blocked", error: "conflict", paths: ["shared.txt"] },
  };
  const merging: StintLogEntry = {
    type: "ticket_merge_started",
    at,
    before: "a".repeat(40),
    tip: "b".repeat(40),
  };
  expect(isStintLogEntry(merging)).toBe(true);
  expect(isStintLogEntry({ ...merging, before: "HEAD" })).toBe(false);
  expect(foldStintLog([started, ended, merging])?.ticketMerge).toEqual({
    state: "pending",
    before: merging.before,
  });
  expect(foldStintLog([started, ended, { ...merging, tip: "c".repeat(40) }])?.ticketMerge).toEqual({
    state: "pending",
  });
  expect(foldStintLog([started, ended, merging, verified, merging])?.ticketMerge).toEqual(
    verified.result,
  );
  expect(isStintLogEntry(ended)).toBe(true);
  expect(isStintLogEntry({ ...ended, checkpointCommit: undefined })).toBe(false);
  expect(isStintLogEntry(verified)).toBe(true);
  expect(
    isStintLogEntry({ ...verified, result: { ...verified.result, retained: "ignored" } }),
  ).toBe(true);
  expect(isStintLogEntry({ ...verified, result: { ...verified.result, retained: "other" } })).toBe(
    false,
  );
  expect(isStintLogEntry({ ...verified, result: { ...verified.result, commit: "HEAD" } })).toBe(
    false,
  );
  expect(foldStintLog([started, verified, ended])?.ticketMerge).toEqual({ state: "pending" });
  expect(foldStintLog([started, ended, blocked, verified])?.ticketMerge).toEqual(blocked.result);
  const conflict = {
    target: `stintwork/${started.stint.workItem}`,
    tip: "b".repeat(40),
    problem: "unfinished" as const,
  };
  const paused = {
    ...blocked,
    result: {
      state: "blocked",
      before: "a".repeat(40),
      paths: ["shared.txt"],
      error: "conflict",
      conflict,
    },
  } satisfies StintLogEntry;
  expect(isStintLogEntry(paused)).toBe(true);
  const attempt = (state: "running" | "failed", id: string) => ({
    ...paused,
    result: { ...paused.result, conflict: { ...conflict, resolution: { state, id } } },
  });
  const resolving = attempt("running", "resolution");
  const failed = attempt("failed", "resolution");
  const retry = attempt("running", "retry");
  expect(isStintLogEntry(resolving)).toBe(true);
  expect(isStintLogEntry(attempt("running", ""))).toBe(false);
  const history = [started, ended, paused, resolving, failed];
  expect(foldStintLog([...history, paused, resolving])?.ticketMerge).toEqual(failed.result);
  expect(foldStintLog([...history, retry, failed])?.ticketMerge).toEqual(retry.result);
  expect(
    isStintLogEntry({
      ...paused,
      result: { ...paused.result, conflict: { ...conflict, tip: "HEAD" } },
    }),
  ).toBe(false);
  expect(
    foldStintLog([
      started,
      ended,
      paused,
      {
        ...verified,
        result: { state: "verified", before: "d".repeat(40), commit: "c".repeat(40) },
      },
    ])?.ticketMerge,
  ).toEqual(paused.result);
  expect(foldStintLog([started, ended, paused, verified, paused])?.ticketMerge).toEqual(
    verified.result,
  );
  const stint = foldStintLog([started, ended, verified, blocked]);
  expect(stint && summarizeStint(stint).ticketMerge).toEqual(verified.result);
});

test("retry conflict log validates and folds into the summary", () => {
  const entry: StintLogEntry = {
    type: "ticket_retry_conflict",
    at: "2026-12-24T00:00:00Z",
    tip: "a".repeat(40),
    paths: ["shared.txt"],
  };
  const ticket = {
    ...started,
    stint: {
      ...started.stint,
      worktree: { path: "/tmp/ticket", branch: "stintwork-tickets/first/01-test" },
    },
  };
  expect(isStintLogEntry(entry)).toBe(true);
  expect(isStintLogEntry({ ...entry, tip: "bad" })).toBe(false);
  expect(isStintLogEntry({ ...entry, paths: ["../outside"] })).toBe(false);
  expect(isStintLogEntry({ ...entry, paths: [] })).toBe(false);
  const stint = foldStintLog([ticket, entry]);
  expect(stint?.retryConflict).toEqual({ tip: entry.tip, paths: entry.paths });
  expect(stint && summarizeStint(stint).retryConflict).toEqual(stint?.retryConflict);
});
