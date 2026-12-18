// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";
import { TicketScopeChoice, ticketNumber, type TicketScope } from "./TicketScopeChoice";
import { ticketOrder } from "./ticket-order";
import type { SequenceStatus } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

function sequenceMessage(
  sequence: Extract<SequenceStatus, { state: "waiting" | "paused" }>,
  labels: Catalog["conversation"]["sequence"],
  t: Catalog,
) {
  const number = ticketNumber;
  const list = (values: string[]) =>
    values.reduce((result, value) => (result ? labels.join(result, value) : value), "");
  if (sequence.state === "waiting") return labels.waiting(number(sequence.ticket));
  if (sequence.reason === "round-done") return labels.roundDone(sequence.round);
  if (sequence.reason === "ticket-done") return labels.ticketDone(number(sequence.ticket));
  if (sequence.reason === "tracker-unavailable") return labels.unavailable;
  if (sequence.reason === "stint-ended") return labels.ended(number(sequence.ticket));
  if (sequence.reason === "stint-failed") return labels.failed(number(sequence.ticket));
  if (sequence.reason === "start-failed") {
    const failures = {
      uncertain: t.conversation.nextStart.uncertain,
      "login-required": t.conversation.nextStart.login,
      "agent-not-prepared": t.conversation.nextStart.notPrepared,
      "agent-unavailable": t.conversation.nextStart.unavailable,
      "approval-stale": t.conversation.nextStart.stale,
    };
    return `${labels.startFailed(number(sequence.ticket))} ${failures[sequence.failure as keyof typeof failures] ?? ""}`.trim();
  }
  if (sequence.selection === "cycle") return labels.cycle(list(sequence.tickets.map(number)));
  if (sequence.selection === "unknown-blocker" && sequence.ticket)
    return labels.unknown(number(sequence.ticket), list(sequence.tickets.map(String)));
  if (sequence.selection === "blocked" && sequence.ticket)
    return labels.blocked(number(sequence.ticket), list(sequence.tickets.map(number)));
  if (sequence.selection === "ready") return labels.ready(sequence.tickets.map(number).join(", "));
  return labels.noEligible(sequence.tickets.map(number).join(", "));
}

export function SequenceBanner({ state }: { state: DrawerState }) {
  const { item, t } = state;
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<TicketScope>("all");
  const [error, setError] = useState(false);
  const sequence = item.sequence;
  if (!sequence || (sequence.state !== "waiting" && sequence.state !== "paused")) return null;
  const labels = t.conversation.sequence;
  const { order, round } = ticketOrder(item.tickets ?? []);
  const ticket = order[0]?.number;
  const numbers = round.map((entry) => ticketNumber(entry.number)).join(", ");
  const message = sequenceMessage(sequence, labels, t);
  async function resume() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/sequence/resume`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            scope: scope === "ticket" ? { kind: scope, ticket } : { kind: scope },
          }),
        },
      );
      if (!response.ok) setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const banner = (
    <ComposerBanner.Root
      detached={!item.activeStint}
      variant={sequence.state === "paused" ? "warning" : "default"}
      density="spacious"
      role="status"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          <CircleAlert />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-0.5">
          <span className="text-base font-medium text-foreground">
            {sequence.state === "waiting" ? labels.waitingTitle : labels.pausedTitle}
          </span>
          <span className="text-muted-foreground">
            {sequence.state === "paused" &&
            (sequence.reason === "tracker-unavailable" ||
              (sequence.reason === "no-eligible" && sequence.selection !== "ready"))
              ? labels.withFix(message)
              : message}
          </span>
          {sequence.state === "paused" && ticket !== undefined && (
            <TicketScopeChoice
              order={order}
              round={round}
              ticket={ticket}
              scope={scope}
              setScope={setScope}
              t={t}
            />
          )}
          {error && <span role="alert">{labels.resumeFailed}</span>}
        </ComposerBanner.Content>
        {sequence.state === "paused" && (
          <ComposerBanner.Actions>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void resume()}>
              {order.length === 0
                ? labels.resume
                : scope === "all"
                  ? labels.continueAll(order.length)
                  : scope === "round"
                    ? labels.continueRound(numbers)
                    : labels.continueTicket(ticketNumber(ticket ?? 0))}
            </Button>
          </ComposerBanner.Actions>
        )}
      </ComposerBanner.Row>
    </ComposerBanner.Root>
  );
  return item.activeStint ? (
    <ComposerBanner.Attachment>{banner}</ComposerBanner.Attachment>
  ) : (
    banner
  );
}
