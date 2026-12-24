// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import type { ReviewFinding } from "./findings.js";
import type { ReviewDecision } from "./review-decisions.js";
import { reviewStanding } from "./review-standing.js";
import type { StintSummary } from "./stints.js";

const finding = (id: string, severity: ReviewFinding["severity"] = "major"): ReviewFinding => ({
  id,
  severity,
  axis: "Spec",
  path: "src/a.ts",
  line: 1,
  title: id,
  body: "Problem",
});
const a = finding("a");
const b = finding("b", "minor");
const base: StintSummary = {
  id: "r",
  workItem: "item",
  stage: "review",
  ticket: null,
  agent: "agent",
  status: "finished",
  startedAt: "2026-01-01T00:00:00Z",
  endedAt: "2026-01-01T00:01:00Z",
  handoff: null,
  checkpointCommit: "x",
  findings: { commit: "x", findings: [a, b] },
};
const fix: StintSummary = {
  ...base,
  id: "f",
  kind: "fix",
  startedAt: "2026-01-01T00:02:00Z",
  findings: undefined,
  findingIds: ["a"],
  cause: {
    stage: "review",
    commit: "x",
    automaticFix: { reviewStintId: "r", reportCommit: "x", reportDigest: "a".repeat(64) },
  },
};
const rereview: StintSummary = {
  ...base,
  id: "r2",
  startedAt: "2026-01-01T00:03:00Z",
  cause: { stage: "review", commit: "x", reReview: { fixStintId: "f" } },
  findings: { commit: "y", findings: [], earlier: [{ id: "a", status: "fixed", note: "Done" }] },
};
const decision = (id: string, status: ReviewDecision["status"]): ReviewDecision => ({
  id,
  kind: "finding",
  status,
  reason: "reason",
  by: "dev",
  at: "2026-01-01T00:00:00Z",
});

test("first review includes all undecided severities", () => {
  expect(reviewStanding([base], [], "review")).toMatchObject({
    open: [a, b],
    followUps: [],
    first: true,
    automaticFixes: 0,
  });
  expect(reviewStanding([base], [decision("a", "accepted")], "review").open).toEqual([b]);
});
test("fixed, not fixed, not sent, and new findings remain distinct", () => {
  const blocker = finding("c", "blocker");
  const minor = finding("d", "minor");
  const report = { ...rereview, findings: { ...rereview.findings!, findings: [blocker, minor] } };
  expect(reviewStanding([report, fix, base], [], "review")).toMatchObject({
    open: [blocker],
    followUps: [b, minor],
    earlier: [{ finding: a, status: "fixed", note: "Done" }],
    automaticFixes: 1,
    first: false,
  });
  expect(
    reviewStanding([report, fix, base], [decision("d", "follow-up")], "review").followUps,
  ).not.toContainEqual(minor);
  report.findings.earlier = [{ id: "a", status: "not-fixed", note: "Still broken" }];
  expect(reviewStanding([report, fix, base], [decision("b", "sent-back")], "review").open).toEqual([
    a,
    b,
    blocker,
  ]);
  expect(reviewStanding([report, fix, base], [decision("a", "resolved")], "review").open).toEqual([
    blocker,
  ]);
});
test("legacy re-review replaces the preceding report", () => {
  const legacy = { ...rereview, findings: { commit: "y", findings: [b] } };
  expect(reviewStanding([legacy, fix, base], [], "review")).toMatchObject({
    open: [],
    followUps: [b],
    earlier: [],
  });
});
test("manual send-back and independent review reset automatic fix count", () => {
  const manual: StintSummary = {
    ...fix,
    id: "manual",
    startedAt: "2026-01-01T00:04:00Z",
    cause: { stage: "review", commit: "x", reviewNote: "note" },
  };
  expect(reviewStanding([manual, rereview, fix, base], [], "review").automaticFixes).toBe(0);
  const independent = { ...base, id: "independent", startedAt: "2026-01-01T00:05:00Z" };
  expect(reviewStanding([independent, rereview, fix, base], [], "review")).toMatchObject({
    automaticFixes: 0,
    first: true,
    open: [a, b],
  });
});
