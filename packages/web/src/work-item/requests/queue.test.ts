// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, permissionPlanDetails } from "@stintwork/core";
import { expect, test } from "vitest";
import { ticketConflictFixture, ticketStintFixture } from "../../ticket-stint-fixture";
import { claudePlan } from "../../plan-test-fixtures";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";
import { additionalRequests, conversationAttentionItems, developerRequests } from "./queue";

test("offers a reply when blocked and the gate when ready", () => {
  const stint = { ...recoveryStint("resumed"), stage: "tickets", waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "tickets";
  item.tickets = [];
  const kinds = () => developerRequests(item, snapshot.workflows).map((request) => request.kind);
  expect(kinds()).toEqual(["reply"]);
  item.activeStint = { ...stint, events: [recoveryPermission("live")] };
  expect(kinds()).toEqual(["permission", "reply"]);
  item.stage = "spec";
  item.activeStint = { ...stint, stage: "spec" };
  expect(item.spec).not.toBeNull();
  expect(kinds()).toEqual(["close-stage"]);
  item.spec = null;
  expect(kinds()).toEqual(["reply"]);
});

test("a waiting implementation reply becomes the gate once resolved", () => {
  const stint = { ...recoveryStint("resumed"), stage: "implement", waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.tickets = [
    {
      number: 1,
      slug: "one",
      title: "One",
      status: "ready-for-agent",
      resolved: false,
      blockedBy: [],
      blocked: false,
      comments: [],
      body: "",
      path: "one.md",
    },
  ];
  expect(
    developerRequests(item, snapshot.workflows).some((request) => request.kind === "reply"),
  ).toBe(true);
  item.activeStint = { ...stint, ticket: 1 };
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).toEqual([
    "reply",
  ]);
  item.tickets[0].resolved = true;
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).toEqual([
    "close-stage",
  ]);
});

test("plain permissions precede questions and plans in arrival order", () => {
  const permission = recoveryPermission("live");
  const question = {
    type: "question_request" as const,
    requestId: "q",
    message: "Choose",
    questions: [],
    schema: {},
  };
  const snapshot = recoverySnapshot({
    ...recoveryStint("resumed"),
    events: [permission, question, claudePlan],
  });
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows)
      .filter((request) => request.kind === "permission" || request.kind === "question")
      .map((request) => request.request.requestId),
  ).toEqual(["permission", "q", claudePlan.requestId]);
});

test("plan requests are identified by plan text, not tool kind", () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  const item = snapshot.workItems[0];
  const active = item.activeStint;
  if (!active) throw new Error("expected active stint");
  item.activeStint = {
    ...active,
    events: [
      { ...claudePlan, kind: "other" },
      {
        ...claudePlan,
        requestId: "no-plan",
        kind: "switch_mode",
        details: JSON.stringify({ rawInput: { planFilePath: "/plan.md" } }),
      },
    ],
  };
  const requests = developerRequests(item, snapshot.workflows).filter(
    (entry) => entry.kind === "permission",
  );
  expect(requests).toHaveLength(2);
  expect(permissionPlanDetails(requests[0].request.details)).toBeUndefined();
  const plans = requests.filter(
    (entry) => permissionPlanDetails(entry.request.details) !== undefined,
  );
  expect(plans).toHaveLength(1);
  expect(plans[0].request.requestId).toBe("claude-plan");
});

test("a stage without a skill offers its gate without a stint", () => {
  const snapshot = recoverySnapshot(recoveryStint());
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "clarify";
  item.activeStint = null;
  item.stints = [];
  const workflow = builtInWorkflows.feature;
  const workflows = {
    ...builtInWorkflows,
    feature: {
      ...workflow,
      stages: workflow.stages.map((stage, index) =>
        index === 0 ? { ...stage, skill: null } : stage,
      ),
    },
  };
  expect(developerRequests(item, workflows).map(({ kind }) => kind)).toContain("close-stage");
});

test("a finished Review stint offers the shared approval banner", () => {
  const snapshot = recoverySnapshot(recoveryStint());
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  item.activeStint = null;
  item.stints = [
    {
      ...recoveryStint(),
      id: "review",
      stage: "review",
      ticket: null,
      status: "finished",
      endedAt: "2026-10-26T11:00:00Z",
      checkpointCommit: "abcdef",
    },
  ];
  expect(developerRequests(item, builtInWorkflows).map(({ kind }) => kind)).toContain(
    "close-stage",
  );
});

test("finished Implement ticket stints offer one close-stage request", () => {
  const snapshot = recoverySnapshot(recoveryStint());
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.activeStint = null;
  item.stints = [1, 2, 3].map((ticket) => ({
    ...recoveryStint(),
    id: `s${ticket}`,
    stage: "implement",
    ticket,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abcdef",
    handoff: {
      stint: `s${ticket}`,
      agent: "codex",
      stoppedAt: "Done",
      unresolved: "None",
      nextStep: "Approve",
    },
  }));
  expect(developerRequests(item, builtInWorkflows).map(({ kind }) => kind)).toEqual([
    "close-stage",
  ]);
  snapshot.attentionItems = [
    {
      kind: "handoff-unresolved",
      id: "ticket",
      workItem: item.slug,
      ticket: 2,
      stintId: "s2",
      agent: "codex",
      title: "Unresolved",
      details: "Question",
      raisedAt: "2026-10-26T11:00:00Z",
    },
  ];
  expect(conversationAttentionItems(snapshot)).toEqual([]);
});

test("an approved stage offers the next stint in Needs you", () => {
  const previous = {
    ...recoveryStint("resumed"),
    stage: "clarify",
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
  };
  const snapshot = recoverySnapshot(previous);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "spec";
  item.column = "spec";
  item.activeStint = null;
  item.stints = [{ ...previous }];
  item.stages.clarify = {
    approved: { by: "Developer", at: "2026-10-26T12:00:00Z", commit: "abcdef0123456789" },
  };
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toContain("start-stage");
});

test("orders simultaneous requests and retains reconnecting permissions until resolved", () => {
  const request = recoveryPermission();
  const stint = {
    ...recoveryStint(),
    waiting: true,
    events: [{ type: "message" as const, id: "question", text: "What next?" }, request],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.memoryProposals = [
    {
      kind: "memory-proposal",
      id: "proposal",
      workItem: item.slug,
      stintId: stint.id,
      agent: stint.agent,
      ticket: null,
      title: "Proposal",
      details: "",
      raisedAt: stint.startedAt,
      path: "GLOSSARY.md",
      diff: "diff",
      baseCommit: "base",
      checkpointCommit: "head",
    },
  ];
  const queue = () => developerRequests(item, builtInWorkflows, snapshot.attentionItems);
  expect(queue().map((entry) => entry.kind)).toEqual(["permission", "close-stage"]);
  item.activeStint = {
    ...stint,
    events: [
      ...stint.events,
      { type: "developer_message", id: "reply", text: "answer", delivery: "queued" },
    ],
  };
  expect(queue().map((entry) => entry.kind)).toEqual(["permission", "close-stage"]);
  item.activeStint = {
    ...stint,
    events: [
      ...stint.events,
      {
        type: "permission_delivery",
        requestId: request.requestId,
        attemptId: request.attemptId,
        outcome: "failed",
      },
    ],
  };
  expect(queue().map((entry) => entry.kind)).toEqual(["close-stage"]);
  item.memoryProposals = [];
  item.activeStint = { ...stint, waiting: false, events: [] };
  expect(queue()).toEqual([]);
});

test("keeps memory ahead of a pending gate and updates after a decision", () => {
  const stint = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abcdef",
    handoff: {
      stint: "recovery-stint",
      agent: "codex" as const,
      stoppedAt: "Done",
      unresolved: "Which format?",
      nextStep: "Approve",
    },
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.memoryProposals = [
    {
      kind: "memory-proposal",
      id: "proposal",
      workItem: item.slug,
      stintId: stint.id,
      agent: stint.agent,
      ticket: null,
      title: "Proposal",
      details: "",
      raisedAt: stint.endedAt,
      path: "GLOSSARY.md",
      diff: "diff",
      baseCommit: "base",
      checkpointCommit: "head",
    },
  ];
  const requests = () => developerRequests(item, builtInWorkflows);
  expect(requests().map((request) => request.kind)).toEqual(["close-stage"]);
  item.memoryProposals.push({ ...item.memoryProposals[0], id: "prior", stintId: "previous-stage" });
  snapshot.attentionItems = item.memoryProposals;
  expect(requests().map((request) => request.kind)).toEqual(["close-stage", "memory-proposal"]);
  expect(conversationAttentionItems(snapshot).map((entry) => entry.id)).toEqual(["prior"]);
  item.memoryProposals = [];
  expect(requests().map((request) => request.kind)).toEqual(["close-stage"]);
});

test("Needs you and the dock share the gate request", () => {
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows).map((request) => request.kind),
  ).toEqual(["close-stage"]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual(["close-stage"]);
  snapshot.workItems[0].activeStint = { ...stint, finishing: true };
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual(["close-stage"]);
});

test("orders permission then questions before replies and removes expired questions", () => {
  const permission = recoveryPermission();
  const question = {
    type: "question_request" as const,
    requestId: "question",
    message: "Choose",
    questions: [],
    schema: { type: "object", properties: {} },
  };
  const plan = {
    ...permission,
    requestId: "plan",
    logicalRequestId: "plan",
    toolCallId: "plan",
    kind: "switch_mode" as const,
    details: JSON.stringify({ rawInput: { plan: "# Plan" } }),
  };
  const stint = {
    ...recoveryStint("resumed"),
    waiting: true,
    events: [question, permission, plan],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  expect(developerRequests(item, snapshot.workflows).map(({ kind }) => kind)).toEqual([
    "permission",
    "question",
    "permission",
    "close-stage",
  ]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual([
    "question",
    "close-stage",
  ]);
  item.activeStint = {
    ...stint,
    events: [
      ...stint.events,
      { type: "question_answer", requestId: "question", answers: {}, outcome: "expired" },
    ],
  };
  expect(developerRequests(item, snapshot.workflows).map(({ kind }) => kind)).toEqual([
    "permission",
    "permission",
    "close-stage",
  ]);
});

test("a failed stage stint appears only when close progress exists", () => {
  const stint = {
    ...recoveryStint("resumed"),
    status: "failed" as const,
    endedAt: "2026-10-26T11:00:00Z",
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  expect(
    developerRequests(item, snapshot.workflows).some((entry) => entry.kind === "close-stage"),
  ).toBe(false);
  item.hasCloseStageProgress = true;
  expect(
    developerRequests(item, snapshot.workflows).some((entry) => entry.kind === "close-stage"),
  ).toBe(true);
});

test("saved progress remains visible even when the originating stint is absent from the snapshot", () => {
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [];
  expect(
    developerRequests(item, snapshot.workflows).some((entry) => entry.kind === "close-stage"),
  ).toBe(false);
  item.hasCloseStageProgress = true;
  expect(
    developerRequests(item, snapshot.workflows).some((entry) => entry.kind === "close-stage"),
  ).toBe(true);
});

test("stage close retains unresolved ticket handoffs", () => {
  const stint = { ...recoveryStint("resumed"), waiting: true };
  const snapshot = recoverySnapshot(stint);
  snapshot.attentionItems = [
    {
      kind: "handoff-unresolved",
      id: "ticket",
      workItem: snapshot.workItems[0].slug,
      ticket: 1,
      stintId: "ticket-stint",
      agent: stint.agent,
      title: "Unresolved",
      details: "Question",
      raisedAt: stint.startedAt,
    },
    {
      kind: "handoff-unresolved",
      id: "stage",
      workItem: snapshot.workItems[0].slug,
      ticket: null,
      stintId: stint.id,
      agent: stint.agent,
      title: "Unresolved",
      details: "Question",
      raisedAt: stint.startedAt,
    },
  ];
  expect(conversationAttentionItems(snapshot).map(({ id }) => id)).toEqual(["ticket"]);
});

test("recovery keeps the originating ticket and attempt after the last peer ends", () => {
  const { snapshot, item } = ticketConflictFixture();
  item.activeStint = null;
  item.additionalActiveStints = [];
  item.stints = item.stints.filter((s) => s.status !== "running");
  const recovery = () =>
    developerRequests(item, snapshot.workflows).find((r) => r.kind === "recovery");
  expect(recovery()?.source).toMatchObject({ ticket: 5, id: "result-5" });
  if (
    item.sequence?.state !== "paused" ||
    item.sequence.reason !== "merge-blocked" ||
    !item.sequence.conflict
  )
    throw new Error("Expected a conflict");
  item.sequence.conflict.resolution = { state: "failed", id: "resolver" };
  expect(recovery()?.source).toMatchObject({ ticket: 5, id: "resolver", resolving: true });
  item.sequence = { state: "paused", reason: "stint-failed", ticket: 8 };
  expect(recovery()?.source).toMatchObject({ ticket: 8, id: "failed-8" });
  item.sequence = { state: "paused", reason: "start-failed", ticket: 8 };
  item.nextStart = {
    workItem: item.slug,
    targetStage: "implement",
    cause: { stage: "tickets", commit: "base" },
    ticket: 8,
    state: "failed",
    startId: "start",
    agent: "codex",
    settings: { permissionLevel: "ask" },
    attempts: [{ id: "new-attempt" }],
  };
  expect(recovery()?.source).toMatchObject({ ticket: 8, id: "new-attempt" });
});

test("only the current start or paused ticket needs recovery, once in both lists", () => {
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.activeStint = null;
  item.stints = [];
  item.stages.tickets = { approved: { commit: "abc" } };
  item.nextStart = {
    workItem: item.slug,
    cause: { stage: "tickets", commit: "abc" },
    targetStage: "implement",
    agent: "codex",
    ticket: 1,
    settings: { permissionLevel: "ask" },
    startId: "start",
    attempts: [{ id: "attempt" }],
    state: "blocked",
    lastFailure: { code: "agent-not-prepared" },
  };
  const requests = () => developerRequests(item, snapshot.workflows);
  expect(requests()).toMatchObject([{ kind: "recovery", mode: "retry" }]);
  item.sequence = {
    state: "paused",
    reason: "start-failed",
    ticket: 1,
    failure: "agent-not-prepared",
  };
  expect(additionalRequests(snapshot).map(({ request }) => request)).toEqual(requests());
  expect(requests()).toMatchObject([{ kind: "recovery", mode: "retry" }]);
  item.sequence = { state: "paused", reason: "tracker-unavailable" };
  expect(requests()).toMatchObject([{ kind: "recovery", mode: "resume" }]);
  item.sequence = undefined;
  item.nextStart.state = "starting";
  expect(additionalRequests(snapshot)).toEqual([]);
  item.nextStart.state = "failed";
  item.stage = "review";
  expect(requests()).toEqual([]);
  item.stage = "ship";
  expect(requests()).toEqual([{ kind: "ship", id: `ship:${item.slug}` }]);
  item.merged = { at: "2026-12-18T10:00:00Z", commit: "abc" };
  expect(requests()).toEqual([]);
  expect(additionalRequests(snapshot)).toEqual([]);
});

test("recovery fallback expires with the visit or yields to saved cleanup progress", () => {
  const snapshot = recoverySnapshot({
    ...recoveryStint("fallback"),
    status: "interrupted",
    endedAt: "2026-10-26T10:05:00Z",
  });
  const item = snapshot.workItems[0];
  const kinds = () => developerRequests(item, snapshot.workflows).map(({ kind }) => kind);
  expect(kinds()).toEqual(["restart"]);
  item.hasCloseStageProgress = true;
  item.recoveryCleanupBlocked = true;
  expect(kinds()).toEqual(["close-stage"]);
  item.hasCloseStageProgress = false;
  item.recoveryCleanupBlocked = false;
  item.stages.do = { reopened: { at: "2026-10-26T11:00:00Z" } };
  expect(kinds()).toEqual([]);
});

test("manual preparation failure offers a fresh brief only until superseded", () => {
  const snapshot = recoverySnapshot({
    ...recoveryStint(),
    recovery: undefined,
    status: "preparation-failed",
    endedAt: "2026-10-26T10:05:00Z",
  });
  const item = snapshot.workItems[0];
  const kinds = () => developerRequests(item, snapshot.workflows).map(({ kind }) => kind);
  expect(kinds()).toEqual(["restart"]);
  item.stints.unshift({
    ...item.stints[0],
    id: "later",
    startedAt: "2026-10-26T11:00:00Z",
    status: "finished",
  });
  expect(kinds()).toEqual(["close-stage"]);
});

test.each(["reviewing", "fixing", "re-reviewing"] as const)(
  "cleanup recovery takes precedence while %s",
  (phase) => {
    const snapshot = recoverySnapshot({ ...recoveryStint(), stage: "review" });
    const item = snapshot.workItems[0];
    item.workflow = "feature";
    item.stage = "review";
    item.reviewRound = { phase, automatic: true };
    expect(developerRequests(item, snapshot.workflows)).toEqual([]);
    item.hasCloseStageProgress = true;
    item.recoveryCleanupBlocked = true;
    expect(developerRequests(item, snapshot.workflows)).toMatchObject([{ kind: "close-stage" }]);
  },
);

test("a handoff outside the gate uses the existing attention id and is counted once", () => {
  const snapshot = recoverySnapshot({ ...recoveryStint("resumed"), stage: "implement", ticket: 2 });
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  const handoff = {
    kind: "handoff-unresolved" as const,
    id: "handoff-unresolved:first",
    workItem: item.slug,
    ticket: 1,
    stintId: "first",
    agent: "codex",
    title: "Unresolved",
    details: "Question",
    raisedAt: "2026-10-26T11:00:00Z",
  };
  snapshot.attentionItems = [handoff, { ...handoff, workItem: "other", id: "other" }];
  expect(developerRequests(item, snapshot.workflows, snapshot.attentionItems)).toEqual([
    { kind: handoff.kind, id: handoff.id, handoff },
  ]);
  expect(additionalRequests(snapshot)).toEqual([]);
  expect(conversationAttentionItems(snapshot)).toEqual(snapshot.attentionItems);
});

test("uncertain delivery is actionable only while the same stint can accept another reply", () => {
  const message = {
    type: "developer_message" as const,
    id: "original",
    text: "Same",
    delivery: "uncertain" as const,
  };
  const active = { ...recoveryStint("resumed"), events: [message] };
  const snapshot = recoverySnapshot(active);
  const item = snapshot.workItems[0];
  const requests = () =>
    developerRequests(item, snapshot.workflows).filter((r) => r.kind === "resend");
  const [request] = requests();
  expect(request.replyId).not.toBe(message.id);
  for (const change of [
    { finishing: true },
    { recovery: recoveryStint("resuming").recovery },
    { events: [message, { ...message, id: request.replyId, delivery: "queued" as const }] },
  ]) {
    item.activeStint = { ...active, ...change };
    expect(requests()).toEqual([]);
  }
  item.activeStint = active;
  item.recoveryCleanupBlocked = true;
  expect(requests()).toEqual([]);
  item.activeStint = null;
  expect(requests()).toEqual([]);
});

test("an inactive merge has one conflict request ahead of the gate and appears in Needs you", () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = item.stints.map((stint) => ({ ...stint, status: "failed" as const }));
  item.stage = "review";
  item.conflictMerge = { mainBranch: "main", mainCommit: "a".repeat(40), unresolved: ["file"] };
  const requests = developerRequests(item, snapshot.workflows);
  expect(requests.filter((request) => request.kind === "conflict-merge")).toHaveLength(1);
  expect(requests.some((request) => request.kind === "close-stage")).toBe(false);
  expect(
    additionalRequests(snapshot).some(({ request }) => request.kind === "conflict-merge"),
  ).toBe(true);
  item.activeStint = recoveryStint("resumed");
  expect(
    developerRequests(item, snapshot.workflows).some(
      (request) => request.kind === "conflict-merge",
    ),
  ).toBe(false);
});

test("waiting tickets keep separate replies and resends instead of a shared approval", () => {
  const { snapshot, item, busy, question } = ticketStintFixture();
  const message = {
    type: "developer_message" as const,
    id: "original",
    text: "Continue",
    delivery: "uncertain" as const,
  };
  item.activeStint = { ...busy, waiting: true };
  item.additionalActiveStints = [{ ...question, waiting: true, events: [message] }];
  expect(developerRequests(item, snapshot.workflows)).toMatchObject([
    { kind: "reply", stint: { id: question.id } },
    { kind: "reply", stint: { id: busy.id } },
    { kind: "resend", stint: { id: question.id } },
  ]);
});

test("isolated ticket stints wait for a verified result, including after manual conflict recovery", () => {
  const active = {
    ...recoveryStint("resumed"),
    stage: "implement",
    ticket: 1,
    waiting: true,
    turnStopped: true,
    worktree: { branch: "stintwork-tickets/recovery/01-result", path: "/ticket" },
    events: [],
  };
  const snapshot = recoverySnapshot(active);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.tickets = [
    {
      number: 1,
      title: "One",
      slug: "one",
      path: "one.md",
      resolved: true,
      status: "resolved",
      body: "",
      blocked: false,
      blockedBy: [],
      comments: [],
    },
  ];
  const requests = () =>
    developerRequests(item, snapshot.workflows, snapshot.attentionItems).map(
      (request) => request.kind,
    );
  expect(requests()).toEqual(["reply"]);
  item.activeStint = null;
  const result = {
    ...active,
    status: "finished" as const,
    checkpointCommit: "tip",
    handoff: {
      stint: active.id,
      agent: active.agent,
      stoppedAt: "Done",
      unresolved: "None",
      nextStep: "Review",
    },
  };
  item.stints = [result];
  expect(requests()).not.toContain("close-stage");
  item.stints[0].ticketMerge = { state: "pending" };
  expect(requests()).not.toContain("close-stage");
  item.stints[0].ticketMerge = { state: "verified", before: "base", commit: "merge" };
  item.stints.unshift({
    ...result,
    id: "resolver",
    status: "failed",
    checkpointCommit: null,
    cause: {
      stage: "implement",
      commit: "base",
      ticketResolution: { stintId: active.id, tip: "tip" },
    },
    startedAt: "2026-12-21T00:00:00Z",
  });
  item.sequence = { state: "paused", reason: "ticket-done", ticket: 1 };
  snapshot.attentionItems = [
    {
      kind: "handoff-unresolved",
      id: "question",
      workItem: item.slug,
      ticket: 1,
      stintId: "resolver",
      agent: active.agent,
      title: "Question",
      details: "Which version?",
      raisedAt: active.startedAt,
    },
  ];
  expect(requests()).toEqual(["close-stage"]);
  expect(conversationAttentionItems(snapshot)).toEqual([]);
  item.ticketEvidenceMissing = true;
  expect(requests()).not.toContain("close-stage");
});

test("waiting Clarify and custom approval gates select the close card", () => {
  const stint = {
    ...recoveryStint("resumed"),
    stage: "clarify",
    ticket: null,
    waiting: true,
    events: [],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "clarify";
  expect(developerRequests(item, snapshot.workflows).map(({ kind }) => kind)).toEqual([
    "close-stage",
  ]);
  const workflow = snapshot.workflows.feature;
  const workflows = {
    ...snapshot.workflows,
    feature: {
      ...workflow,
      stages: workflow.stages.map((stage) =>
        stage.id === "clarify" ? { ...stage, id: "custom" } : stage,
      ),
    },
  };
  item.stage = "custom";
  item.activeStint = { ...stint, stage: "custom" };
  expect(developerRequests(item, workflows).map(({ kind }) => kind)).toEqual(["close-stage"]);
});

test("a waiting evidence gate retains both its close card and reply", () => {
  const stint = {
    ...recoveryStint("resumed"),
    stage: "review",
    ticket: null,
    waiting: true,
    events: [],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  expect(developerRequests(item, snapshot.workflows).map(({ kind }) => kind)).toEqual([
    "reply",
    "close-stage",
  ]);
});

test("a ticket sequence waiting for its agent asks for a reply, never for approval", () => {
  const stint = {
    ...recoveryStint("resumed"),
    stage: "implement",
    ticket: 1,
    waiting: true,
    events: [],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.tickets = [];
  const kinds = () => developerRequests(item, snapshot.workflows).map((request) => request.kind);
  expect(kinds()).toEqual(["close-stage"]);
  item.sequence = { state: "waiting", ticket: 1 };
  expect(kinds()).toEqual(["reply"]);
});

test("missing worktrees suppress stale requests and attention", () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  const item = snapshot.workItems[0];
  item.missingWorktree = { ownCommits: 1, behind: 0 };
  expect(developerRequests(item, snapshot.workflows, snapshot.attentionItems)).toEqual([]);
  expect(additionalRequests(snapshot).filter((entry) => entry.workItem.slug === item.slug)).toEqual(
    [],
  );
  expect(
    conversationAttentionItems(snapshot).filter((entry) => entry.workItem === item.slug),
  ).toEqual([]);
});
