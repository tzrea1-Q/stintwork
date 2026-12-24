// SPDX-License-Identifier: Apache-2.0
import type { ReviewFinding } from "./findings.js";
import type { ReviewDecision } from "./review-decisions.js";
import type { StintSummary } from "./stints.js";

export function reviewStanding(
  stints: readonly StintSummary[],
  decisions: readonly ReviewDecision[],
  stageId = "review",
) {
  const ordered = stints
    .filter((stint) => stint.stage === stageId && stint.status !== "preparation-failed")
    .slice()
    .reverse()
    .sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""));
  let standing: ReviewFinding[] = [];
  let earlier: { finding: ReviewFinding; status: "fixed" | "not-fixed"; note: string }[] = [];
  let automaticFixes = 0;
  let first = true;
  for (const stint of ordered) {
    if (stint.kind === "fix") {
      if (stint.cause?.reviewNote) automaticFixes = 0;
      if (stint.cause?.automaticFix) automaticFixes++;
      continue;
    }
    if (!stint.cause?.reReview) {
      standing = [];
      earlier = [];
      automaticFixes = 0;
      first = true;
    } else first = false;
    const report = stint.findings;
    if (!report?.findings) continue;
    if (!first && report.earlier) {
      const sent =
        ordered.find((candidate) => candidate.id === stint.cause?.reReview?.fixStintId)
          ?.findingIds ?? [];
      earlier = report.earlier.flatMap((entry) => {
        const finding = standing.find((candidate) => candidate.id === entry.id);
        return finding && sent.includes(entry.id)
          ? [{ finding, status: entry.status, note: entry.note }]
          : [];
      });
      const fixed = new Set(
        earlier.filter((entry) => entry.status === "fixed").map((entry) => entry.finding.id),
      );
      standing = standing.filter((finding) => !fixed.has(finding.id));
      standing.push(...report.findings);
    } else {
      earlier = [];
      standing = [...report.findings];
    }
  }
  const undecided = standing.filter(
    (finding) =>
      !decisions.some(
        (decision) =>
          decision.kind === "finding" &&
          decision.id === finding.id &&
          ["resolved", "accepted", "follow-up"].includes(decision.status),
      ),
  );
  return {
    open: undecided.filter(
      (finding) =>
        first ||
        finding.severity === "blocker" ||
        finding.severity === "major" ||
        decisions.some(
          (decision) =>
            decision.kind === "finding" &&
            decision.id === finding.id &&
            decision.status === "sent-back",
        ),
    ),
    followUps: first
      ? []
      : undecided.filter(
          (finding) =>
            (finding.severity === "minor" || finding.severity === "nit") &&
            !decisions.some(
              (decision) =>
                decision.kind === "finding" &&
                decision.id === finding.id &&
                decision.status === "sent-back",
            ),
        ),
    earlier,
    automaticFixes,
    first,
  };
}
