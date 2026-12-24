// SPDX-License-Identifier: Apache-2.0
import type { SequenceStatus, StintSummary } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";
import { ticketNumber } from "./TicketScopeChoice";

export function sequenceMessage(
  sequence: Extract<SequenceStatus, { state: "waiting" | "paused" }>,
  labels: Catalog["conversation"]["sequence"],
  stint?: StintSummary,
) {
  const number = ticketNumber;
  const list = (values: string[]) =>
    values.reduce((result, value) => (result ? labels.join(result, value) : value), "");
  if (sequence.state === "waiting") return labels.waiting(number(sequence.ticket));
  if (sequence.reason === "awaiting-merge") return labels.awaitingMerge(number(sequence.ticket));
  if (sequence.reason === "merge-blocked")
    return (sequence.paths.length ? labels.mergeConflict : labels.mergeBlocked)(
      number(sequence.ticket),
    );
  if (sequence.reason === "round-done") return labels.roundDone(sequence.round);
  if (sequence.reason === "ticket-done") return labels.ticketDone(number(sequence.ticket));
  if (sequence.reason === "tracker-recovered") return labels.trackerRecovered;
  if (sequence.reason === "tracker-unavailable") return labels.unavailable;
  if (sequence.reason === "stint-ended") return labels.ended(number(sequence.ticket));
  if (sequence.reason === "stint-failed") {
    if (
      stint?.ticket === sequence.ticket &&
      stint.retryConflict &&
      stint.worktree &&
      !stint.checkpointCommit
    )
      return labels.retryConflict(
        number(sequence.ticket),
        stint.retryConflict.paths.join(", "),
        stint.worktree.path,
      );
    return labels.failed(number(sequence.ticket));
  }
  if (sequence.reason === "start-failed") return labels.startFailed(number(sequence.ticket));
  if (sequence.selection === "cycle") return labels.cycle(list(sequence.tickets.map(number)));
  if (sequence.selection === "unknown-blocker" && sequence.ticket)
    return labels.unknown(number(sequence.ticket), list(sequence.tickets.map(String)));
  if (sequence.selection === "unknown-blocker")
    return `${labels.missing} · ${list(sequence.tickets.map(number))}`;
  if (sequence.selection === "blocked" && sequence.ticket)
    return labels.blocked(number(sequence.ticket), list(sequence.tickets.map(number)));
  if (sequence.selection === "ready") return labels.ready(sequence.tickets.map(number).join(", "));
  return labels.noEligible(sequence.tickets.map(number).join(", "));
}
