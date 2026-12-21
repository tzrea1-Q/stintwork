// SPDX-License-Identifier: Apache-2.0
import { LoaderCircle } from "lucide-react";
import { agentName } from "../../agent-name";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";

export function reviewProgress(state: DrawerState) {
  const { item, t } = state;
  const round = item.reviewRound;
  if (!round || round.phase === "waiting" || item.recoveryCleanupBlocked) return null;
  const agent = agentName(item.activeStint?.agent ?? item.nextStart?.agent ?? "", state.agents);
  const labels = t.conversation.reviewRound;
  return round.phase === "checking"
    ? labels.checking
    : round.phase === "fixing"
      ? round.mergeConflicts
        ? labels.resolvingConflicts(
            round.mergeConflicts.files.length,
            round.mergeConflicts.mainBranch,
            agent,
          )
        : round.automatic
          ? labels.fixing(round.findings ?? 0, agent)
          : labels.fixingManual(round.findings ?? 0, agent)
      : round.phase === "re-reviewing"
        ? labels.reReviewing(agent)
        : labels.reviewing(agent);
}

export function ReviewRound({ state }: { state: DrawerState }) {
  const { item, t } = state;
  const round = item.reviewRound;
  if (!round) return null;
  if (round.phase === "waiting") {
    const reason =
      round.reason === "fix-unresolved"
        ? t.conversation.reviewRound.unresolved
        : round.reason === "automatic-fix-unrecorded"
          ? t.conversation.reviewRound.unrecorded
          : round.reason === "no-implementation-stage"
            ? t.review.diff.noImplementation
            : round.reason === "report-invalid"
              ? t.conversation.reviewRound.invalid
              : round.reason === "checkpoint-moved"
                ? t.conversation.nextStart.checkpointMoved
                : null;
    return reason ? (
      <div className="whitespace-pre-wrap break-words text-muted-foreground">
        <p>{reason}</p>
        {round.reason === "fix-unresolved" && round.unresolved && <p>{round.unresolved}</p>}
      </div>
    ) : null;
  }
  const message = reviewProgress(state);
  const banner = (
    <ComposerBanner.Root detached={!item.activeStint} role="status">
      <ComposerBanner.Row>
        <ComposerBanner.Icon>
          <LoaderCircle className="animate-spin" />
        </ComposerBanner.Icon>
        <ComposerBanner.Content>{message}</ComposerBanner.Content>
      </ComposerBanner.Row>
    </ComposerBanner.Root>
  );
  return item.activeStint ? (
    <ComposerBanner.Attachment>{banner}</ComposerBanner.Attachment>
  ) : (
    banner
  );
}
