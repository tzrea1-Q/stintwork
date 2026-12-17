// SPDX-License-Identifier: Apache-2.0
import {
  gateStints,
  hasUnresolvedHandoff,
  type ProjectSnapshot,
  type Stint,
  type WorkflowDefinitions,
} from "@stintwork/core";

export function reviewRound(
  item: ProjectSnapshot["workItems"][number],
  workflows: WorkflowDefinitions,
  history: readonly Stint[],
): ProjectSnapshot["workItems"][number]["reviewRound"] {
  if (
    workflows[item.workflow]?.stages.find((stage) => stage.id === item.stage)?.gate !== "evidence"
  )
    return;
  const stints = gateStints(item, workflows);
  const latest = stints.at(-1);
  const full = history.find((stint) => stint.id === latest?.id);
  const fix = [...stints].reverse().find((stint) => stint.kind === "fix");
  const fullFix = history.find((stint) => stint.id === fix?.id);
  const automatic =
    !!fullFix?.cause?.automaticFix ||
    !!item.nextStart?.cause.automaticFix ||
    !!latest?.error?.startsWith("automatic-fix-unrecorded:");
  const report = [...stints].reverse().find((stint) => stint.kind !== "fix")?.findings;
  const findings = report?.findings?.length;
  const reReviewPending =
    latest?.kind === "fix" && item.nextStart?.cause.reReview?.fixStintId === latest.id;
  const fixPending =
    latest?.kind !== "fix" && item.nextStart?.cause.automaticFix?.reviewStintId === latest?.id;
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
    reReviewPending &&
    item.nextStart?.state === "failed" &&
    item.nextStart.lastFailure?.code === "checkpoint-moved"
      ? "checkpoint-moved"
      : latest?.kind === "fix" &&
          full?.handoff?.unresolved &&
          hasUnresolvedHandoff(full.handoff.unresolved)
        ? "fix-unresolved"
        : latest?.error?.startsWith("automatic-fix-unrecorded:")
          ? "automatic-fix-unrecorded"
          : latest?.kind !== "fix" && latest?.status === "finished" && !report?.findings
            ? "report-invalid"
            : findings && item.sendBackReason
              ? "no-implementation-stage"
              : undefined;
  return {
    phase,
    automatic,
    ...(reason ? { reason } : {}),
    ...(reason === "fix-unresolved" ? { unresolved: full?.handoff?.unresolved } : {}),
    ...(findings === undefined ? {} : { findings }),
  };
}
