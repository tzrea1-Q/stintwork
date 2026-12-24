// SPDX-License-Identifier: Apache-2.0
import {
  CoreTextError,
  type DeveloperNote,
  type ReviewDecision,
  recordReviewDecision,
  recordReviewDeveloperNote,
} from "@stintwork/core";

import { commitWorkItemReview, withRepoLock } from "@stintwork/git";
import { createNodeRepoFiles } from "./repo-files.js";

export const APPROVE_REVIEW_REASON = "Accepted when approving Review";

export async function saveWorkItemReview(
  worktree: string,
  slug: string,
  decision: ReviewDecision | readonly ReviewDecision[],
  rejection?:
    | { path: string; baseCommit: string }
    | readonly { path: string; baseCommit: string }[],
  sendBack?: { workflow?: string; note: DeveloperNote; workflowPath?: string },
) {
  return withRepoLock(worktree, async () => {
    const existing = createNodeRepoFiles(worktree).read(`.scratch/${slug}/review.yaml`);
    const decisions = "kind" in decision ? [decision] : decision;
    if (!decisions.length && !sendBack)
      throw new CoreTextError({ code: "review.decisionRequired" });
    let text = existing ?? "decisions: []\n";
    for (const entry of decisions) text = recordReviewDecision(text, entry);
    if (sendBack) text = recordReviewDeveloperNote(text, sendBack.note);
    const bulkAcceptance =
      decisions.length > 1 &&
      decisions.every(
        (entry) =>
          (entry.kind === "finding" || entry.kind === "risky-path") &&
          entry.status === "accepted" &&
          entry.reason === APPROVE_REVIEW_REASON,
      );
    const findings = decisions.filter((entry) => entry.kind === "finding").length;
    const risks = decisions.filter((entry) => entry.kind === "risky-path").length;
    const subject = `Accept ${findings} review findings${risks ? ` and ${risks} risky paths` : ""} for ${slug}`;
    return commitWorkItemReview(
      worktree,
      slug,
      text,
      bulkAcceptance
        ? `${subject}\n\n${decisions.map((entry) => `${entry.kind}: ${entry.id}`).join("\n")}`
        : decisions.length
          ? decisions
              .map((entry) => `Record ${entry.kind} ${entry.id} as ${entry.status} for ${slug}`)
              .join("\n\n")
          : `Send back ${slug} from Ship`,
      rejection,
      sendBack?.workflow,
      sendBack?.workflowPath,
    );
  });
}
