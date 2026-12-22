// SPDX-License-Identifier: Apache-2.0
import { outstandingMerge, ticketsForSelection } from "./ticket-merge.js";
import { pausedTickets, sequenceStatus, type ProjectSnapshot, type Stint } from "@stintwork/core";

export function itemSequence(
  item: ProjectSnapshot["workItems"][number],
  snapshot: ProjectSnapshot,
  stints: readonly Stint[],
) {
  if (
    snapshot.workflows[item.workflow]?.stages.find((stage) => stage.id === item.stage)?.column !==
    "implement"
  )
    return;
  const history = stints.filter(
    (stint) =>
      !stint.cause?.ticketResolution &&
      stint.workItem === item.slug &&
      stint.stage === item.stage &&
      stint.ticket !== null,
  );
  const pending = outstandingMerge(history, item.slug);
  if (pending?.ticket && pending.ticketMerge?.state === "pending")
    return { state: "paused", reason: "awaiting-merge", ticket: pending.ticket } as const;
  if (pending?.ticket && pending.ticketMerge?.state === "blocked")
    return {
      state: "paused",
      reason: "merge-blocked",
      ticket: pending.ticket,
      branch: pending.worktree.branch,
      target: pending.ticketMerge.conflict?.target ?? `stintwork/${item.slug}`,
      ...(pending.ticketMerge.conflict && pending.ticketMerge.before
        ? {
            conflict: {
              ...pending.ticketMerge.conflict,
              before: pending.ticketMerge.before,
              stintId: pending.id,
            },
          }
        : {}),
      paths: pending.ticketMerge.paths,
      error: pending.ticketMerge.error,
    } as const;
  const intent = item.nextStart?.targetStage === item.stage ? item.nextStart : undefined;
  const unavailable = trackerUnavailable(item, snapshot, history.length > 0);
  if (!item.tickets.length && !history.length && !intent?.ticket && !unavailable) return;
  // A later successful peer must not hide an earlier failure once all places are free.
  const paused =
    !item.github && item.stage
      ? pausedTickets(item.stints, item.stage, intent?.scope).values().next().value
      : undefined;
  if (
    paused?.ticket &&
    !unavailable &&
    !history.some((s) => s.status === "running") &&
    (!intent || intent.state === "started" || intent.state === "superseded")
  )
    return {
      state: "paused",
      reason:
        paused.status === "finished" || paused.status === "stopped"
          ? "stint-ended"
          : "stint-failed",
      ticket: paused.ticket,
    } as const;
  return sequenceStatus(
    unavailable ? null : ticketsForSelection(item),
    history.map((stint) => ({
      ticket: stint.ticket,
      status: stint.status,
      waiting: stint.waiting,
      stoppedTurn: stint.turnStopped,
      unattended:
        (!item.github &&
          !!intent?.scope &&
          intent.scope.kind !== "ticket" &&
          stint.ticketMerge?.state === "verified") ||
        stint.events.some(
          (event) => event.type === "other" && event.kind === "sequence_unattended_finish",
        ),
    })),
    intent,
  );
}

export function githubTrackerUnavailable(item: ProjectSnapshot["workItems"][number]): boolean {
  return !!(
    item.github &&
    (item.github.stale ||
      item.github.ticketsStale ||
      item.github.ticketsKnown === false ||
      item.github.complete === false)
  );
}

export function trackerUnavailable(
  item: ProjectSnapshot["workItems"][number],
  snapshot: Pick<ProjectSnapshot, "warnings">,
  hasHistory: boolean,
): boolean {
  return (
    (!item.tickets.length && hasHistory) ||
    snapshot.warnings.some(
      (warning) =>
        (warning.path === ".git" && warning.message.startsWith("Cannot discover worktrees")) ||
        (warning.path.startsWith(`.scratch/${item.slug}/issues/`) &&
          !/^(Blocked by references missing ticket |Dependency cycle;)/.test(warning.message)),
    ) ||
    githubTrackerUnavailable(item)
  );
}
