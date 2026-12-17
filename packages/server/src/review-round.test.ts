// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { builtInWorkflows, type ProjectSnapshot, type Stint } from "@stintwork/core";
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

test("Review round derives waiting, errors, fixes and running reviews from the current visit", () => {
  expect(reviewRound(base, builtInWorkflows, [review])).toEqual({
    phase: "waiting",
    automatic: false,
    findings: 0,
  });
  const failed = {
    ...review,
    error: "automatic-fix-unrecorded: disk full",
    findings: { commit: "head", findings: [{ id: "r:1" }] },
  } as Stint;
  expect(reviewRound({ ...base, stints: [failed] }, builtInWorkflows, [failed])).toMatchObject({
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
  expect(
    reviewRound({ ...base, stints: [fix, review] }, builtInWorkflows, [fix, review]),
  ).toMatchObject({ phase: "fixing", automatic: true });
  expect(
    reviewRound({ ...base, stints: [{ ...review, status: "running" }] }, builtInWorkflows, [
      review,
    ]),
  ).toMatchObject({ phase: "reviewing" });
  const finishedFix = {
    ...fix,
    status: "finished",
    handoff: { unresolved: "Need input" },
  } as Stint;
  expect(
    reviewRound({ ...base, stints: [finishedFix, review] }, builtInWorkflows, [
      finishedFix,
      review,
    ]),
  ).toMatchObject({ phase: "waiting", reason: "fix-unresolved", unresolved: "Need input" });
  const settledFix = { ...finishedFix, handoff: { unresolved: "None" } } as Stint;
  const nextStart = {
    state: "close-pending",
    cause: { stage: "review", commit: "head", reReview: { fixStintId: "fix" } },
  } as NonNullable<ProjectSnapshot["workItems"][number]["nextStart"]>;
  expect(
    reviewRound({ ...base, nextStart, stints: [settledFix, review] }, builtInWorkflows, [
      settledFix,
      review,
    ]),
  ).toMatchObject({ phase: "checking" });
  expect(
    reviewRound(
      {
        ...base,
        nextStart: { ...nextStart, state: "failed", lastFailure: { code: "checkpoint-moved" } },
        stints: [settledFix, review],
      },
      builtInWorkflows,
      [settledFix, review],
    ),
  ).toMatchObject({ phase: "waiting", reason: "checkpoint-moved" });
  expect(
    reviewRound(
      { ...base, nextStart: { ...nextStart, state: "starting" }, stints: [settledFix, review] },
      builtInWorkflows,
      [settledFix, review],
    ),
  ).toMatchObject({ phase: "re-reviewing" });
  const rereview = {
    ...review,
    id: "r2",
    status: "running",
    startedAt: "2026-01-01T00:00:02Z",
  } as Stint;
  expect(
    reviewRound({ ...base, stints: [rereview, settledFix, review] }, builtInWorkflows, [
      rereview,
      settledFix,
      review,
    ]),
  ).toMatchObject({ phase: "re-reviewing" });
  const invalid = { ...review, findings: { commit: "head", findings: null } } as Stint;
  expect(reviewRound({ ...base, stints: [invalid] }, builtInWorkflows, [invalid])).toMatchObject({
    phase: "waiting",
    reason: "report-invalid",
  });
  const findings = { ...failed, error: undefined };
  expect(
    reviewRound(
      { ...base, sendBackReason: "no-implementation-stage", stints: [findings] },
      builtInWorkflows,
      [findings],
    ),
  ).toMatchObject({ reason: "no-implementation-stage" });
  expect(reviewRound({ ...base, stage: "implement" }, builtInWorkflows, [review])).toBeUndefined();
});
