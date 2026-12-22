// SPDX-License-Identifier: Apache-2.0
import {
  indexProject,
  createMemoryRepoFiles,
  questionsFromSchema,
  type Stint,
  type StintEvent,
} from "@stintwork/core";
import { claudePlan } from "./plan-test-fixtures";
import { recoveryPermission, recoveryStint } from "./recovery-test-fixtures";

export function ticketStintFixture() {
  const schema = {
    type: "object",
    required: ["choice"],
    properties: { choice: { type: "string", title: "Destination" } },
  };
  const ticket = (number: number, ...events: StintEvent[]): Stint => ({
    ...recoveryStint("resumed"),
    stage: "implement",
    ticket: number,
    id: `ticket-${number}-abcdef12-3456-7890-abcd-ef1234567890`,
    startedAt: `2026-10-26T10:0${number}:00Z`,
    waiting: false,
    conversational: true,
    events: [{ type: "message", id: "message", text: `Progress on ticket ${number}` }, ...events],
  });
  const permission = ticket(1, recoveryPermission("live"));
  const question = ticket(2, {
    type: "question_request",
    requestId: "question",
    message: "Where?",
    schema,
    questions: questionsFromSchema(schema),
  });
  const plan = ticket(3, {
    ...claudePlan,
    requestId: "permission",
    logicalRequestId: "logical",
    attemptId: "third",
  });
  const busy = ticket(4);
  const earlier: Stint = {
    ...ticket(2),
    id: "previous",
    status: "stopped",
    startedAt: "2026-10-26T09:00:00Z",
    endedAt: "2026-10-26T09:30:00Z",
    events: [{ type: "message", id: "message", text: "Earlier attempt" }],
  };
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/recovery/workflow.yaml": "workflow: feature\nstage: implement\n",
      ".scratch/recovery/spec.md": "# Recovery",
      ...Object.fromEntries(
        [1, 2, 3, 4].map((number) => [
          `.scratch/recovery/issues/0${number}-work.md`,
          `# Ticket ${number}\nStatus: ready-for-agent\nBlocked by: none\n`,
        ]),
      ),
    }),
    { name: "Recovery fixture" },
    { stints: [busy, plan, question, permission, earlier], warnings: [] },
  );
  const item = snapshot.workItems[0];
  item.worktreePath = "/worktrees/recovery";
  return { snapshot, item, permission, question, plan, busy, earlier };
}

export function ticketProgressFixture() {
  const fixture = ticketStintFixture();
  const { item, earlier } = fixture;
  for (const number of [5, 6, 7]) {
    item.tickets.push({
      ...item.tickets[0],
      number,
      title: number === 7 ? `Follow-up ${"long-path/".repeat(12)}` : `Ticket ${number}`,
      path: `.scratch/recovery/issues/0${number}-work.md`,
      blocked: number === 7,
      blockedBy: number === 7 ? [5] : [],
      resolved: number === 6,
    });
    if (number !== 7)
      item.stints.push({
        ...earlier,
        ticket: number,
        id: `result-${number}`,
        status: "finished",
        worktree: {
          path: `/projects/${"long-directory/".repeat(8)}.ticket-0${number}-abcdef12-3456-7890-abcd-ef1234567890`,
          branch: `stintwork-tickets/recovery/0${number}-abcdef12-3456-7890-abcd-ef1234567890`,
        },
        ticketMerge:
          number === 5
            ? { state: "pending" }
            : { state: "verified", before: "base", commit: "tip", retained: "ignored" },
      });
  }
  item.tickets.push({
    ...item.tickets[0],
    number: 8,
    path: ".scratch/recovery/issues/08-work.md",
    title: "Ticket 8",
  });
  item.stints.push({
    ...earlier,
    id: "failed-8",
    ticket: 8,
    status: "failed",
    worktree: { path: "/ticket-8", branch: "stintwork-tickets/recovery/08-failed" },
    error: "Connection lost",
  });
  return fixture;
}

export function ticketConflictFixture() {
  const fixture = ticketProgressFixture();
  const { item } = fixture;
  const branch = "stintwork-tickets/recovery/05-abcdef12-3456-7890-abcd-ef1234567890";
  const paths = [`packages/${"long-directory/".repeat(10)}shared.ts`, "README.md"];
  const target = "stintwork/recovery";
  const before = "b".repeat(40);
  const conflict = { target, tip: "a".repeat(40), problem: "missingTicket" as const };
  const result = item.stints.find((s) => s.ticket === 5);
  if (!result) throw new Error("Missing ticket");
  result.checkpointCommit = conflict.tip;
  result.worktree = { branch, path: "/ticket-05" };
  result.ticketMerge = { state: "blocked", paths, before, error: "Conflict", conflict };
  item.sequence = {
    state: "paused",
    reason: "merge-blocked",
    ticket: 5,
    branch,
    paths,
    target,
    error: "Conflict",
    conflict: { ...conflict, before, stintId: result.id },
  };
  return { ...fixture, paths, branch, before, conflict };
}
