// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, permissionPlanDetails } from "@stintwork/core";
import { expect, test } from "vitest";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";
import { additionalRequests, conversationAttentionItems, developerRequests } from "./queue";
import { claudePlan } from "../../plan-test-fixtures";

test("offers a reply for a waiting stage with unmet output, but not when ready or blocked by a request", () => {
  const stint = { ...recoveryStint("resumed"), stage: "tickets", waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "tickets";
  item.tickets = [];
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).toContain(
    "reply",
  );
  item.activeStint = { ...stint, events: [recoveryPermission("live")] };
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).not.toContain(
    "reply",
  );
  item.activeStint = stint;
  item.stage = "spec";
  item.activeStint = { ...stint, stage: "spec" };
  expect(item.spec).not.toBeNull();
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).not.toContain(
    "reply",
  );
  item.spec = null;
  expect(developerRequests(item, snapshot.workflows).map((request) => request.kind)).toContain(
    "reply",
  );
});

test("a waiting implementation stage offers reply only while a ticket is unresolved", () => {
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
    "close-stage",
  ]);
  item.tickets[0].resolved = true;
  expect(
    developerRequests(item, snapshot.workflows).some((request) => request.kind === "reply"),
  ).toBe(false);
});

test("open requests retain their arrival order across kinds", () => {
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
  ).toEqual([permission.requestId, "q", claudePlan.requestId]);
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
  expect(requests[0].request.requestId).toBe("claude-plan");
  expect(permissionPlanDetails(requests[0].request.details)).toBeDefined();
  expect(requests[1].request.requestId).toBe("no-plan");
  expect(permissionPlanDetails(requests[1].request.details)).toBeUndefined();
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
  item.memoryProposals = [];
  expect(requests().map((request) => request.kind)).toEqual(["close-stage"]);
});

test("Needs you counts one waiting stint while composer retains reply and finish", () => {
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows).map((request) => request.kind),
  ).toEqual(["close-stage"]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual([
    "reply",
    "close-stage",
  ]);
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
    "question",
    "permission",
    "permission",
    "close-stage",
  ]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual([
    "reply",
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
