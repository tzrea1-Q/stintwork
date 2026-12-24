// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseReviewDecisions, type ReviewDecision } from "@stintwork/core";
import { afterEach, expect, test } from "vitest";
import { saveWorkItemReview } from "./review-writes.js";

const roots: string[] = [];
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("concurrent decisions preserve both records", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-review-writes-"));
  roots.push(root);
  git(root, "init", "--quiet", "--initial-branch=stintwork/first");
  git(root, "config", "user.name", "Developer");
  git(root, "config", "user.email", "developer@example.invalid");
  git(root, "commit", "--allow-empty", "--quiet", "-m", "Fixture");
  const decision = (id: string): ReviewDecision => ({
    id,
    kind: "finding",
    status: "resolved",
    reason: "",
    by: "Developer",
    at: "2026-10-10T10:00:00Z",
  });
  await Promise.all([
    saveWorkItemReview(root, "first", decision("one")),
    saveWorkItemReview(root, "first", decision("two")),
  ]);
  expect(
    parseReviewDecisions(readFileSync(join(root, ".scratch/first/review.yaml"), "utf8")),
  ).toEqual(expect.arrayContaining([decision("one"), decision("two")]));
});

test.each<[ReviewDecision["kind"], ReviewDecision["status"], string]>([
  ["finding", "open", "Record finding review-1 as open for first"],
  ["finding", "resolved", "Record finding review-1 as resolved for first"],
  ["finding", "accepted", "Record finding review-1 as accepted for first"],
  ["finding", "sent-back", "Record finding review-1 as sent-back for first"],
  ["memory-proposal", "open", "Record memory-proposal review-1 as open for first"],
  ["memory-proposal", "accepted", "Record memory-proposal review-1 as accepted for first"],
  ["memory-proposal", "rejected", "Record memory-proposal review-1 as rejected for first"],
])("records a %s decision with status %s in its commit subject", async (kind, status, subject) => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-review-writes-"));
  roots.push(root);
  git(root, "init", "--quiet", "--initial-branch=stintwork/first");
  git(root, "config", "user.name", "Developer");
  git(root, "config", "user.email", "developer@example.invalid");
  mkdirSync(join(root, ".scratch/first"), { recursive: true });
  writeFileSync(join(root, ".scratch/first/spec.md"), "# First");
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const decision: ReviewDecision = {
    id: "review-1",
    kind,
    status,
    reason: "Developer reviewed",
    by: "Developer",
    at: "2026-10-10T10:00:00Z",
  };
  const commit = await saveWorkItemReview(root, "first", decision);
  expect(git(root, "show", "--format=%s", "--no-patch", commit)).toBe(subject);
  expect(git(root, "show", "--format=", "--name-only", commit)).toBe(".scratch/first/review.yaml");
  expect(
    parseReviewDecisions(readFileSync(join(root, ".scratch/first/review.yaml"), "utf8")),
  ).toEqual([decision]);
});

test("records a short subject and decision ids for a bulk Review acceptance", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-review-writes-"));
  roots.push(root);
  git(root, "init", "--quiet", "--initial-branch=stintwork/first");
  git(root, "config", "user.name", "Developer");
  git(root, "config", "user.email", "developer@example.invalid");
  mkdirSync(join(root, ".scratch/first"), { recursive: true });
  writeFileSync(join(root, ".scratch/first/spec.md"), "# First");
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const base = {
    status: "accepted",
    reason: "Accepted when approving Review",
    by: "Developer",
    at: "2026-10-10T10:00:00Z",
  } as const;
  const decisions: ReviewDecision[] = [
    { ...base, kind: "finding", id: "review:1" },
    { ...base, kind: "finding", id: "review:2" },
    { ...base, kind: "risky-path", id: "src/a", blob: "a".repeat(40) },
  ];
  const commit = await saveWorkItemReview(root, "first", decisions);
  expect(git(root, "show", "--format=%s", "--no-patch", commit)).toBe(
    "Accept 2 review findings and 1 risky paths for first",
  );
  expect(git(root, "show", "--format=%b", "--no-patch", commit)).toContain(
    "finding: review:2\nrisky-path: src/a",
  );
  expect(
    parseReviewDecisions(readFileSync(join(root, ".scratch/first/review.yaml"), "utf8")),
  ).toEqual(decisions);
});
