// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { en } from "../../i18n/en";
import type { DrawerState } from "../useDrawerState";
import { ReviewRound } from "./ReviewRound";

test.each([
  ["reviewing", "Reviewing · Codex"],
  ["fixing", "Fixing 3 findings automatically · Codex"],
  ["checking", "Running checks on the fix"],
  ["re-reviewing", "Re-reviewing the fix · Codex"],
] as const)("shows the %s review round", (phase, message) => {
  const state = {
    t: en,
    agents: [],
    item: { reviewRound: { phase, automatic: true, findings: 3 }, activeStint: { agent: "codex" } },
  } as unknown as DrawerState;
  render(<ReviewRound state={state} />);
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

test.each([
  ["fix-unresolved", "The fix left unresolved items."],
  ["automatic-fix-unrecorded", "The automatic fix could not be recorded."],
  ["no-implementation-stage", "This workflow has no implementation stage to fix findings."],
  ["report-invalid", "The Review report is missing or invalid. Start Review again."],
  [
    "checkpoint-moved",
    "The fix checkpoint changed. Start a new Review to review the current commit.",
  ],
] as const)("shows the waiting reason %s", (reason, message) => {
  const state = {
    t: en,
    agents: [],
    item: {
      reviewRound: { phase: "waiting", automatic: true, reason, unresolved: "Needs follow-up" },
    },
  } as unknown as DrawerState;
  render(<ReviewRound state={state} />);
  expect(screen.getByText(message)).toBeVisible();
  if (reason === "fix-unresolved") expect(screen.getByText("Needs follow-up")).toBeVisible();
});

test("a developer-requested fix is not described as automatic", () => {
  const state = {
    t: en,
    agents: [],
    item: {
      reviewRound: { phase: "fixing", automatic: false, findings: 1 },
      activeStint: { agent: "codex" },
    },
  } as unknown as DrawerState;
  render(<ReviewRound state={state} />);
  expect(screen.getByText("Fixing 1 finding · Codex")).toBeVisible();
});

test("shows merge conflict progress with its branch and agent", () => {
  const state = {
    t: en,
    agents: [],
    item: {
      reviewRound: {
        phase: "fixing",
        automatic: false,
        mergeConflicts: { mainBranch: "main", files: ["a", "b"] },
      },
      activeStint: { agent: "codex" },
    },
  } as unknown as DrawerState;
  render(<ReviewRound state={state} />);
  expect(screen.getByText("Resolving 2 conflicts with main · Codex")).toBeVisible();
});
