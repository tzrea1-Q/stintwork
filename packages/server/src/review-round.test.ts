// SPDX-License-Identifier: Apache-2.0

import { builtInWorkflows, type ProjectSnapshot, type Stint } from "@stintwork/core";
import { expect, test } from "vitest";
import { reviewRound } from "./review-round.js";

const review = {
  id: "r",
  workItem: "first",
  stage: "review",
  status: "finished",
  startedAt: "2026-01-01T00:00:00Z",
  findings: { commit: "head", findings: [] },
  handoff: null,
} as unknown as Stint;
const base = {
  slug: "first",
  workflow: "feature",
  stage: "review",
  stages: {},
  stints: [review],
} as unknown as ProjectSnapshot["workItems"][number];

test("three automatic fixes leave open findings at the limit", () => {
  const history: Stint[] = [review];
  for (let i = 1; i <= 3; i++) {
    history.push({
      ...review,
      id: `f${i}`,
      kind: "fix",
      startedAt: `2026-01-01T00:00:0${i * 2 - 1}Z`,
      cause: {
        stage: "review",
        commit: "head",
        automaticFix: { reviewStintId: "r", reportCommit: "head", reportDigest: "a".repeat(64) },
      },
    } as Stint);
    history.push({
      ...review,
      id: `r${i}`,
      startedAt: `2026-01-01T00:00:0${i * 2}Z`,
      cause: { stage: "review", commit: "head", reReview: { fixStintId: `f${i}` } },
      findings: {
        commit: "head",
        findings: [
          {
            id: `new${i}`,
            axis: "Spec",
            severity: "major",
            path: "a",
            line: 1,
            title: "Issue",
            body: "Problem",
          },
        ],
      },
    } as Stint);
  }
  expect(reviewRound({ ...base, stints: history.reverse() }, builtInWorkflows)).toMatchObject({
    phase: "waiting",
    reason: "fix-limit",
    findings: 1,
    followUps: 0,
    automaticFixes: 3,
  });
});

test("Review round derives waiting, errors, fixes and running reviews from the current visit", () => {
  expect(reviewRound(base, builtInWorkflows)).toEqual({
    phase: "waiting",
    automatic: false,
    findings: 0,
    followUps: 0,
    automaticFixes: 0,
  });
  const failed = {
    ...review,
    error: "automatic-fix-unrecorded: disk full",
    findings: { commit: "head", findings: [{ id: "r:1" }] },
  } as Stint;
  expect(reviewRound({ ...base, stints: [failed] }, builtInWorkflows)).toMatchObject({
    phase: "waiting",
    reason: "automatic-fix-unrecorded",
    findings: 1,
  });
  const fix = {
    ...review,
    id: "fix",
    kind: "fix",
    status: "running",
    startedAt: "2026-01-01T00:00:01Z",
    cause: {
      stage: "review",
      commit: "head",
      automaticFix: { reviewStintId: "r", reportCommit: "head", reportDigest: "a".repeat(64) },
    },
  } as Stint;
  expect(reviewRound({ ...base, stints: [fix, review] }, builtInWorkflows)).toMatchObject({
    phase: "fixing",
    automatic: true,
  });
  expect(
    reviewRound({ ...base, stints: [{ ...review, status: "running" }] }, builtInWorkflows),
  ).toMatchObject({ phase: "reviewing" });
  const finishedFix = {
    ...fix,
    status: "finished",
    handoff: { unresolved: "Need input" },
  } as Stint;
  expect(reviewRound({ ...base, stints: [finishedFix, review] }, builtInWorkflows)).toMatchObject({
    phase: "waiting",
    reason: "fix-unresolved",
    unresolved: "Need input",
  });
  const settledFix = { ...finishedFix, handoff: { unresolved: "None" } } as Stint;
  const nextStart = {
    state: "close-pending",
    cause: { stage: "review", commit: "head", reReview: { fixStintId: "fix" } },
  } as NonNullable<ProjectSnapshot["workItems"][number]["nextStart"]>;
  expect(
    reviewRound({ ...base, nextStart, stints: [settledFix, review] }, builtInWorkflows),
  ).toMatchObject({ phase: "checking" });
  expect(
    reviewRound(
      {
        ...base,
        nextStart: { ...nextStart, state: "failed", lastFailure: { code: "checkpoint-moved" } },
        stints: [settledFix, review],
      },
      builtInWorkflows,
    ),
  ).toMatchObject({ phase: "waiting", reason: "checkpoint-moved" });
  expect(
    reviewRound(
      { ...base, nextStart: { ...nextStart, state: "starting" }, stints: [settledFix, review] },
      builtInWorkflows,
    ),
  ).toMatchObject({ phase: "re-reviewing" });
  const rereview = {
    ...review,
    id: "r2",
    cause: { stage: "review", commit: "head", reReview: { fixStintId: "fix" } },
    status: "running",
    startedAt: "2026-01-01T00:00:02Z",
  } as Stint;
  expect(
    reviewRound({ ...base, stints: [rereview, settledFix, review] }, builtInWorkflows),
  ).toMatchObject({ phase: "re-reviewing" });
  const independent = { ...rereview, cause: undefined, findings: undefined };
  expect(
    reviewRound({ ...base, stints: [independent, settledFix, review] }, builtInWorkflows),
  ).toEqual({ phase: "reviewing", automatic: false, automaticFixes: 0, followUps: 0 });
  const invalid = { ...review, findings: { commit: "head", findings: null } } as Stint;
  expect(reviewRound({ ...base, stints: [invalid] }, builtInWorkflows)).toMatchObject({
    phase: "waiting",
    reason: "report-invalid",
  });
  const findings = { ...failed, error: undefined };
  expect(
    reviewRound(
      { ...base, sendBackReason: "no-implementation-stage", stints: [findings] },
      builtInWorkflows,
    ),
  ).toMatchObject({ reason: "no-implementation-stage" });
  expect(reviewRound({ ...base, stage: "implement" }, builtInWorkflows)).toBeUndefined();
});

test("merge conflict fix reports its files while running and unresolved state afterwards", () => {
  const cause = {
    stage: "review",
    commit: "head",
    mergeConflicts: { mainBranch: "main", mainCommit: "a".repeat(40), paths: ["file"] },
  };
  const fix = {
    ...review,
    id: "fix",
    kind: "fix",
    status: "running",
    cause,
    startedAt: "2026-01-01T00:00:01Z",
  } as Stint;
  const item = {
    ...base,
    stints: [fix, review],
    conflictMerge: {
      mainBranch: "main",
      mainCommit: cause.mergeConflicts.mainCommit,
      unresolved: ["file"],
    },
  };
  expect(reviewRound(item, builtInWorkflows)).toMatchObject({
    phase: "fixing",
    mergeConflicts: { mainBranch: "main", files: ["file"] },
  });
  expect(
    reviewRound({ ...item, stints: [{ ...fix, status: "failed" }, review] }, builtInWorkflows),
  ).toMatchObject({ phase: "waiting", reason: "merge-unresolved" });
});
