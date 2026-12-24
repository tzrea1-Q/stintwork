// SPDX-License-Identifier: Apache-2.0

import { type CoreText, coreText } from "./core-text.js";
import type { ProjectSnapshot } from "./project.js";

import type { ReviewDecision } from "./review-decisions.js";
import type { RiskyPath, StintSummary } from "./stints.js";

export function riskyPathAccepted(risk: RiskyPath, decisions: readonly ReviewDecision[] = []) {
  return decisions.some(
    (decision) =>
      decision.kind === "risky-path" &&
      decision.id === risk.path &&
      decision.blob === risk.blob &&
      decision.status === "accepted" &&
      typeof decision.reason === "string" &&
      !!decision.reason.trim(),
  );
}

export type EvidenceContext = {
  slug: string;
  merged?: ProjectSnapshot["workItems"][number]["merged"];
  github?: { repository: string; number: number };
  headCommit?: string;
  evidenceChangedPaths?: Record<string, string[] | null>;
};

/** Only the latest Review stint supplies current evidence; older stints remain history. */
export function latestReviewStint(stints: readonly StintSummary[], stageId = "review") {
  return (
    stints.find(
      ({ stage, status, kind }) =>
        stage === stageId && status !== "preparation-failed" && kind !== "fix",
    ) ?? null
  );
}

export function remainingReview(item: {
  stints?: readonly StintSummary[];
  stage?: string;
  reviewDecisions?: readonly ReviewDecision[];
  riskyPaths?: readonly RiskyPath[];
}) {
  const decisions = item.reviewDecisions ?? [];
  return {
    findings: (latestReviewStint(item.stints ?? [], item.stage)?.findings?.findings ?? []).filter(
      ({ id }) =>
        !decisions.some(
          (decision) =>
            decision.kind === "finding" &&
            decision.id === id &&
            (decision.status === "resolved" || decision.status === "accepted"),
        ),
    ),
    risks: (item.riskyPaths ?? []).filter((risk) => !riskyPathAccepted(risk, decisions)),
  };
}

export function isOwnRecordPath(
  item: { slug: string; github?: { repository: string; number: number } },
  path: string,
): boolean {
  return (
    path === `.scratch/${item.slug}/workflow.yaml` ||
    path === `.scratch/${item.slug}/review.yaml` ||
    (!!item.github &&
      path ===
        `.stintwork/github/${item.github.repository.toLowerCase()}/${item.github.number}/workflow.yaml`)
  );
}

/** Unknown comparisons fail closed. Only this work item's bookkeeping is exempt. */
export function evidenceStale(item: EvidenceContext, commit: string): boolean {
  if (item.merged) return false;
  if (!item.headCommit) return true;
  if (item.headCommit === commit) return false;
  const paths = item.evidenceChangedPaths?.[commit];
  return !paths || paths.some((path) => !isOwnRecordPath(item, path));
}

export type ReviewGateCondition = {
  id: "review" | "findings" | "checks" | "freshness" | "memory" | "risky-paths";
  label: CoreText;
  ready: boolean;
  action: CoreText;
};

export function configuredChecks(item: ProjectSnapshot["workItems"][number]) {
  return (item.checkCommands ?? []).map((command) =>
    item.checks?.find((check) => check.name === command.name && check.command === command.command),
  );
}

export function failedChecksForApproval(item: ProjectSnapshot["workItems"][number]) {
  const results = configuredChecks(item);
  if (
    item.checkExecution?.endedAt === null ||
    results.some((result) => result?.status !== "failed" && result?.status !== "passed")
  )
    return [];
  return results.flatMap((result) =>
    result?.status === "failed" ? [{ name: result.name, commit: result.commit }] : [],
  );
}

export function failedChecksApproval(
  item: ProjectSnapshot["workItems"][number],
  gate: { reason: CoreText | null; conditions: { id: string; ready: boolean }[] },
  reason: unknown,
): { code: string } | { reason: string; checks: { name: string; commit: string }[] } {
  if (gate.conditions.some((condition) => condition.id === "findings" && !condition.ready))
    return { code: "findings-undecided" };
  if (gate.conditions.some((condition) => condition.id === "freshness" && !condition.ready))
    return { code: "evidence-stale" };
  const unmet = gate.conditions.filter((condition) => !condition.ready);
  const checks = failedChecksForApproval(item);
  if (
    gate.reason?.code !== "gate.runChecks" ||
    unmet.length !== 1 ||
    unmet[0].id !== "checks" ||
    !checks.length
  )
    return { code: "failed-checks-not-eligible" };
  if (typeof reason !== "string" || !reason.trim())
    return { code: "failed-checks-reason-required" };
  return { reason, checks };
}

export function reviewGateConditions(
  item: ProjectSnapshot["workItems"][number],
  stageReason: CoreText | null,
  stageId = "review",
): ReviewGateCondition[] {
  const report = latestReviewStint(item.stints, stageId)?.findings;
  const checks = configuredChecks(item);
  const undecided = report?.findings?.filter(
    (finding) =>
      !item.reviewDecisions?.some(
        (decision) =>
          decision.kind === "finding" &&
          decision.id === finding.id &&
          (decision.status === "resolved" || decision.status === "accepted"),
      ),
  );
  const failedChecks = checks.filter((result) => result?.status === "failed");
  // ponytail: recognise common test summaries only; use structured reporter output when available.
  const failedCount =
    failedChecks.length === 1
      ? /(?:\btests:?\s+(\d+)\s+failed\b|\b(\d+)\s+failing tests?\b)/i.exec(
          failedChecks[0]?.outputExcerpt ?? "",
        )
      : null;
  const reviewReady = stageReason === null && report?.findings != null;
  const checksReady =
    item.checkCommands !== undefined &&
    item.checkExecution?.endedAt !== null &&
    checks.every((result) => result?.status === "passed");
  const fresh =
    !!item.headCommit &&
    !item.reviewEvidenceError &&
    !!report &&
    !evidenceStale(item, report.commit) &&
    checks.every((result) => !!result && !evidenceStale(item, result.commit));
  const memoryReady = !item.reviewEvidenceError && item.memoryProposals?.length === 0;
  const unhandledRisks = item.riskyPaths?.filter(
    (risk) => !riskyPathAccepted(risk, item.reviewDecisions),
  );
  const risksReady = !item.reviewEvidenceError && unhandledRisks?.length === 0;
  const conditions: ReviewGateCondition[] = [
    {
      id: "review",
      label: coreText({
        code: reviewReady
          ? "gate.reviewFinished"
          : report?.findings == null
            ? "gate.findingsMissing"
            : "gate.reviewMissing",
      }),
      ready: reviewReady,
      action: stageReason ?? coreText({ code: "gate.recordFindings" }),
    },
    {
      id: "findings",
      label: undecided?.length
        ? coreText({ code: "gate.findingsUndecided", params: { count: String(undecided.length) } })
        : coreText({ code: undecided ? "gate.findingsDecided" : "gate.findingsMissing" }),
      ready: undecided?.length === 0,
      action: coreText({ code: "gate.decideFindings" }),
    },
    {
      id: "checks",
      label:
        failedCount && Number(failedCount[1] ?? failedCount[2]) > 0
          ? coreText({
              code: "gate.checksFailedTests",
              params: {
                name: failedChecks[0]?.name ?? "",
                count: failedCount[1] ?? failedCount[2],
              },
            })
          : failedChecks.length
            ? coreText({
                code: "gate.checksFailedNames",
                params: { names: failedChecks.map((check) => check?.name).join(", ") },
              })
            : coreText({ code: checksReady ? "gate.checksPassing" : "gate.checksMissing" }),
      ready: checksReady,
      action: coreText({ code: "gate.runChecks" }),
    },
    {
      id: "freshness",
      label: coreText({ code: fresh ? "gate.evidenceFresh" : "gate.evidenceStale" }),
      ready: fresh,
      action:
        (item.reviewEvidenceError ? { text: item.reviewEvidenceError } : null) ??
        coreText({ code: "gate.refreshEvidence" }),
    },
    {
      id: "memory",
      label: memoryReady
        ? coreText({ code: "gate.memoryDecided" })
        : item.memoryProposals?.length
          ? coreText({
              code: "gate.memoryPending",
              params: { count: String(item.memoryProposals.length) },
            })
          : coreText({ code: "gate.memoryUnavailable" }),
      ready: memoryReady,
      action: coreText({ code: "gate.decideMemory" }),
    },
    {
      id: "risky-paths",
      label: risksReady
        ? coreText({ code: "gate.riskyPathsHandled" })
        : unhandledRisks?.length
          ? coreText({
              code: "gate.riskyPathsPending",
              params: { count: String(unhandledRisks.length) },
            })
          : coreText({ code: "gate.riskyPathsUnavailable" }),
      ready: risksReady,
      action: coreText({ code: "gate.handleRiskyPaths" }),
    },
  ];
  return conditions;
}
