// SPDX-License-Identifier: Apache-2.0
import { selectNextTicket, type TicketSelection } from "./ticket-sequence.js";
import type { TicketConflict } from "./stints.js";
import type { Ticket } from "./work-items.js";
import type { TicketScope } from "./start-intent.js";

export type SequenceStatus =
  | { state: "running"; ticket: number }
  | { state: "waiting"; ticket: number }
  | { state: "stopped-turn"; ticket: number }
  | { state: "done" }
  | { state: "paused"; reason: "awaiting-merge"; ticket: number }
  | {
      state: "paused";
      reason: "merge-blocked";
      ticket: number;
      branch: string;
      target: string;
      conflict?: TicketConflict & { before: string; stintId: string };
      verification?: TicketConflict & { before: string; stintId: string };
      paths: string[];
      error: string;
    }
  | { state: "paused"; reason: "stint-ended"; ticket: number }
  | { state: "paused"; reason: "stint-failed"; ticket: number }
  | { state: "paused"; reason: "start-failed"; ticket: number; failure?: string }
  | { state: "paused"; reason: "tracker-unavailable" }
  | { state: "paused"; reason: "tracker-recovered" }
  | { state: "paused"; reason: "round-done"; round: number }
  | { state: "paused"; reason: "ticket-done"; ticket: number }
  | {
      state: "paused";
      reason: "no-eligible";
      selection: TicketSelection["kind"];
      tickets: number[];
      ticket?: number;
    };

type SequenceStint = {
  ticket: number | null;
  status: string;
  waiting?: boolean;
  stoppedTurn?: boolean;
  unattended?: boolean;
};
export function sequenceStatus(
  tickets: readonly Ticket[] | null,
  stints: readonly SequenceStint[],
  intent?: { state: string; ticket?: number; scope?: TicketScope; lastFailure?: { code: string } },
): SequenceStatus {
  const active = stints.find((stint) => stint.status === "running" && stint.ticket !== null);
  if (active?.ticket != null) {
    if (!active.waiting) return { state: "running", ticket: active.ticket };
    if (active.stoppedTurn) return { state: "stopped-turn", ticket: active.ticket };
    return { state: "waiting", ticket: active.ticket };
  }
  if (intent?.ticket && ["ready", "starting"].includes(intent.state))
    return { state: "running", ticket: intent.ticket };
  if (tickets === null) return { state: "paused", reason: "tracker-unavailable" };
  if (intent?.ticket && ["blocked", "failed", "uncertain"].includes(intent.state))
    return {
      state: "paused",
      reason: "start-failed",
      ticket: intent.ticket,
      ...(intent.state === "uncertain"
        ? { failure: "uncertain" }
        : intent.lastFailure
          ? { failure: intent.lastFailure.code }
          : {}),
    };
  const last = stints.find((stint) => stint.ticket !== null);
  if (last?.ticket != null && ["failed", "interrupted", "preparation-failed"].includes(last.status))
    return { state: "paused", reason: "stint-failed", ticket: last.ticket };
  if (last?.ticket != null && ["stopped", "finished"].includes(last.status) && !last.unattended)
    return { state: "paused", reason: "stint-ended", ticket: last.ticket };
  const selection = selectNextTicket(tickets, intent?.scope);
  if (selection.kind === "round-done")
    return { state: "paused", reason: "round-done", round: selection.round };
  if (selection.kind === "ticket-done")
    return { state: "paused", reason: "ticket-done", ticket: selection.ticket };
  if (selection.kind === "tracker-unavailable")
    return { state: "paused", reason: "tracker-unavailable" };
  if (selection.kind === "all-resolved") return { state: "done" };
  const blockers = "tickets" in selection ? selection.tickets : [];
  const affected =
    selection.kind === "blocked" || selection.kind === "unknown-blocker"
      ? tickets?.find(
          (ticket) =>
            !ticket.resolved &&
            blockers.length > 0 &&
            blockers.every((number) => ticket.blockedBy.includes(number)),
        )?.number
      : undefined;
  return {
    state: "paused",
    reason: "no-eligible",
    ...(affected === undefined ? {} : { ticket: affected }),
    selection: selection.kind,
    tickets:
      "tickets" in selection ? selection.tickets : "ticket" in selection ? [selection.ticket] : [],
  };
}
