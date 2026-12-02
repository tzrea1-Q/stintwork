// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows } from "@stintwork/core";
import { expect, test } from "vitest";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";
import { additionalRequests, developerRequests } from "./queue";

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
  expect(queue().map((entry) => entry.kind)).toEqual([
    "permission",
    "reply",
    "finish",
    "memory-proposal",
  ]);
  expect(queue()[0]).toMatchObject({ request: { binding: "reconnecting" } });
  expect(queue()[1]).toMatchObject({ excerpt: "What next?", rowId: "question" });
  item.activeStint = {
    ...stint,
    events: [
      ...stint.events,
      { type: "developer_message", id: "reply", text: "answer", delivery: "queued" },
    ],
  };
  expect(queue().map((entry) => entry.kind)).toEqual(["permission", "reply", "memory-proposal"]);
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
  expect(queue().map((entry) => entry.kind)).toEqual(["reply", "finish", "memory-proposal"]);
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
  expect(requests().map((request) => request.kind)).toEqual(["memory-proposal", "gate"]);
  expect(requests()[1]).toMatchObject({ unresolved: "Which format?" });
  item.memoryProposals = [];
  expect(requests().map((request) => request.kind)).toEqual(["gate"]);
});

test("Needs you counts one waiting stint while composer retains reply and finish", () => {
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows).map((request) => request.kind),
  ).toEqual(["reply", "finish"]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual(["reply"]);
  snapshot.workItems[0].activeStint = { ...stint, finishing: true };
  expect(additionalRequests(snapshot)).toEqual([]);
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
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [question, permission] };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  expect(developerRequests(item, snapshot.workflows).map(({ kind }) => kind)).toEqual([
    "permission",
    "question",
    "reply",
    "finish",
  ]);
  expect(additionalRequests(snapshot).map(({ request }) => request.kind)).toEqual([
    "question",
    "reply",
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
    "reply",
    "finish",
  ]);
});
