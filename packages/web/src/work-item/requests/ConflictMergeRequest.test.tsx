// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows } from "@stintwork/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import type { DrawerState } from "../useDrawerState";
import { ConflictMergeRequest } from "./ConflictMergeRequest";

test("warning card places pager and actions in the row and restores focus after Escape", async () => {
  const state = {
    t: en,
    agents: [],
    workflows: builtInWorkflows,
    workflow: builtInWorkflows.feature,
    item: {
      slug: "first",
      stage: "review",
      workflow: "feature",
      stages: {},
      stints: [],
      conflictMerge: { mainBranch: "main", mainCommit: "a".repeat(40), unresolved: ["a", "b"] },
      conflictResolutionAgent: "codex",
    },
  } as unknown as DrawerState;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
  render(<ConflictMergeRequest state={state} pager={<span>Pager</span>} />);
  const card = screen.getByRole("region", { name: "Merge conflicts" });
  expect(card).toHaveAttribute("data-variant", "warning");
  expect(within(card).getByText("2 files still need resolving")).toBeVisible();
  const actions = card.querySelector("[data-request-actions]");
  expect(actions).toContainElement(within(card).getByText("Pager"));
  const discard = within(card).getByRole("button", { name: "Discard this merge" });
  const user = userEvent.setup();
  await user.click(discard);
  expect(screen.getByRole("dialog", { name: "Discard this merge" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(discard).toHaveFocus();
  vi.unstubAllGlobals();
});
