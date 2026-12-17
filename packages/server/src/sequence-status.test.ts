// SPDX-License-Identifier: Apache-2.0
import { createMemoryRepoFiles, indexProject } from "@stintwork/core";
import { expect, test } from "vitest";
import { itemSequence } from "./sequence-status.js";

test("a malformed ticket pauses instead of selecting an incomplete tracker", () => {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
      ".scratch/first/spec.md": "# First\n",
      ".scratch/first/issues/01-first.md": "# First\nBlocked by: none\n",
      ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: none\n",
    }),
    { name: "Test" },
  );
  expect(itemSequence(snapshot.workItems[0], snapshot, [])).toEqual({
    state: "paused",
    reason: "tracker-unavailable",
  });
});
