// SPDX-License-Identifier: Apache-2.0
import { createMemoryRepoFiles, indexProject } from "@stintwork/core";
import { expect, test } from "vitest";
import { nextStageChoice } from "./next-stage-choice.js";
import { trackerUnavailable } from "./sequence-status.js";

function choice(first: string, second = "ready-for-agent", blockers = "01") {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: tickets\n",
      ".scratch/first/spec.md": "# First\n",
      ".scratch/first/issues/01-first.md": `# First\nStatus: ${first}\nBlocked by: none\n`,
      ".scratch/first/issues/02-second.md": `# Second\nStatus: ${second}\nBlocked by: ${blockers}\n`,
    }),
    { name: "Test" },
  );
  return nextStageChoice(snapshot.workItems[0], snapshot.workflows, [{ id: "codex" }]);
}

test("chooses the first eligible ticket and its configured agent", () => {
  expect(choice("ready-for-agent")).toEqual({
    stage: "implement",
    agent: "codex",
    willStart: true,
    ticket: 1,
  });
  expect(choice("deferred", "ready-for-agent", "none")).toEqual({
    stage: "implement",
    agent: "codex",
    willStart: true,
    ticket: 2,
  });
});

test("without a model choice the next stage uses its configured agent", () => {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: clarify\n",
      ".scratch/first/spec.md": "# First\n",
    }),
    { name: "Test" },
  );
  const workflow = snapshot.workflows.feature;
  snapshot.workflows.feature = {
    ...workflow,
    stages: workflow.stages.map((stage, index) =>
      index === 1 ? { ...stage, agent: "claude" } : stage,
    ),
  };
  expect(
    nextStageChoice(
      snapshot.workItems[0],
      snapshot.workflows,
      [{ id: "codex" }, { id: "claude" }],
      [],
    ),
  ).toMatchObject({ agent: "claude", willStart: true });
});

test("reports why no ticket can start", () => {
  expect(choice("deferred")).toEqual({
    stage: "implement",
    agent: null,
    willStart: false,
    reason: "blocked",
  });
  expect(choice("resolved", "resolved")).toEqual({
    stage: "implement",
    agent: null,
    willStart: false,
    reason: "all-resolved",
  });
  expect(choice("resolved", "ready-for-agent", "99")).toEqual({
    stage: "implement",
    agent: null,
    willStart: false,
    reason: "unknown-blocker",
  });
});

test.each([
  { ticketsKnown: true, ticketsStale: true },
  { ticketsKnown: false, ticketsStale: false },
  { ticketsKnown: true, ticketsStale: false, complete: false },
])("unavailable GitHub tickets never authorize the next implementation stint: %j", (state) => {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: tickets\n",
      ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
    }),
    { name: "Test" },
  );
  const item = snapshot.workItems[0];
  item.github = {
    repository: "owner/repo",
    repositoryId: "R",
    issueId: "I",
    number: 1,
    url: "https://github.com/owner/repo/issues/1",
    complete: true,
    bound: true,
    ...state,
  };
  expect(trackerUnavailable(item, snapshot, true)).toBe(true);
  expect(nextStageChoice(item, snapshot.workflows, [{ id: "codex" }])).toEqual({
    stage: "implement",
    agent: null,
    willStart: false,
    reason: "tracker-unavailable",
  });
  item.tickets = [];
  expect(nextStageChoice(item, snapshot.workflows, [{ id: "codex" }])).toEqual({
    stage: "implement",
    agent: null,
    willStart: false,
    reason: "tracker-unavailable",
  });
});
