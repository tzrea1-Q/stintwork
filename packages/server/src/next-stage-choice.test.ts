// SPDX-License-Identifier: Apache-2.0
import { createMemoryRepoFiles, indexProject } from "@stintwork/core";
import { expect, test } from "vitest";
import { nextStageChoice } from "./next-stage-choice.js";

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
