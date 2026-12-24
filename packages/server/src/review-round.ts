// SPDX-License-Identifier: Apache-2.0
import {
  gateStints,
  hasUnresolvedHandoff,
  reviewStanding,
  type ProjectSnapshot,
  type WorkflowDefinitions,
} from "@stintwork/core";

export function reviewRound(
  item: ProjectSnapshot["workItems"][number],
  workflows: WorkflowDefinitions,
): ProjectSnapshot["workItems"][number]["reviewRound"] {
  if (
    workflows[item.workflow]?.stages.find((stage) => stage.id === item.stage)?.gate !== "evidence"
  )
    return;
  const stints = gateStints(item, workflows);
  const latest = stints.at(-1);
  const fix =
    latest?.kind === "fix"
      ? latest
      : stints.find(
          (stint) => stint.kind === "fix" && stint.id === latest?.cause?.reReview?.fixStintId,
        );
  const report = latest?.kind === "fix" ? undefined : latest?.findings;
  const standing = reviewStanding(stints, item.reviewDecisions ?? [], item.stage);
  const findings =
    latest?.kind === "fix"
      ? latest.findingIds?.length
      : report?.findings
        ? standing.open.length
        : undefined;
  const reReviewPending =
    latest?.kind === "fix" && item.nextStart?.cause.reReview?.fixStintId === latest.id;
  const fixPending =
    !!latest &&
    latest.kind !== "fix" &&
    item.nextStart?.cause.automaticFix?.reviewStintId === latest.id;
  const automatic =
    !!fix?.cause?.automaticFix ||
    fixPending ||
    !!latest?.error?.startsWith("automatic-fix-unrecorded:");
  const phase =
    latest?.status === "running"
      ? latest.kind === "fix"
        ? "fixing"
        : fix
          ? "re-reviewing"
          : "reviewing"
      : reReviewPending && item.nextStart?.state === "close-pending"
        ? "checking"
        : reReviewPending && item.nextStart && ["ready", "starting"].includes(item.nextStart.state)
          ? "re-reviewing"
          : fixPending &&
              item.nextStart &&
              ["close-pending", "ready", "starting"].includes(item.nextStart.state)
            ? "fixing"
            : "waiting";
  const reason =
    item.conflictMerge && item.conflictMerge.unresolved.length > 0 && latest?.status !== "running"
      ? "merge-unresolved"
      : reReviewPending &&
          item.nextStart?.state === "failed" &&
          item.nextStart.lastFailure?.code === "checkpoint-moved"
        ? "checkpoint-moved"
        : latest?.kind === "fix" &&
            latest?.handoff?.unresolved &&
            hasUnresolvedHandoff(latest.handoff.unresolved)
          ? "fix-unresolved"
          : latest?.error?.startsWith("automatic-fix-unrecorded:")
            ? "automatic-fix-unrecorded"
            : latest?.kind !== "fix" && latest?.status === "finished" && !report?.findings
              ? "report-invalid"
              : latest?.kind !== "fix" &&
                  latest?.status === "finished" &&
                  findings &&
                  standing.automaticFixes >= 3
                ? "fix-limit"
                : findings && item.sendBackReason
                  ? "no-implementation-stage"
                  : undefined;
  return {
    phase,
    automatic,
    ...(reason ? { reason } : {}),
    ...(fix?.cause?.mergeConflicts && phase === "fixing"
      ? {
          mergeConflicts: {
            mainBranch: fix.cause.mergeConflicts.mainBranch,
            files: fix.cause.mergeConflicts.paths,
          },
        }
      : {}),
    ...(reason === "fix-unresolved" ? { unresolved: latest?.handoff?.unresolved } : {}),
    ...(findings === undefined ? {} : { findings }),
    followUps: standing.followUps.length,
    automaticFixes: standing.automaticFixes,
  };
}
