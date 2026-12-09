// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";

export function SequenceBanner({ state }: { state: DrawerState }) {
  const { item, t } = state;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const sequence = item.sequence;
  if (!sequence || (sequence.state !== "waiting" && sequence.state !== "paused")) return null;
  const labels = t.conversation.sequence;
  const number = (value: number) => String(value).padStart(2, "0");
  const list = (values: string[]) =>
    values.reduce((result, value) => (result ? labels.join(result, value) : value), "");
  const message =
    sequence.state === "waiting"
      ? labels.waiting(number(sequence.ticket))
      : sequence.reason === "tracker-unavailable"
        ? labels.unavailable
        : sequence.reason === "stint-ended"
          ? labels.ended(number(sequence.ticket))
          : sequence.reason === "stint-failed"
            ? labels.failed(number(sequence.ticket))
            : sequence.reason === "start-failed"
              ? `${labels.startFailed(number(sequence.ticket))} ${sequence.failure === "uncertain" ? t.conversation.nextStart.uncertain : sequence.failure === "login-required" ? t.conversation.nextStart.login : sequence.failure === "agent-not-prepared" ? t.conversation.nextStart.notPrepared : sequence.failure === "agent-unavailable" ? t.conversation.nextStart.unavailable : sequence.failure === "approval-stale" ? t.conversation.nextStart.stale : ""}`.trim()
              : sequence.selection === "cycle"
                ? labels.cycle(list(sequence.tickets.map(number)))
                : sequence.selection === "unknown-blocker" && sequence.ticket
                  ? labels.unknown(number(sequence.ticket), list(sequence.tickets.map(String)))
                  : sequence.selection === "blocked" && sequence.ticket
                    ? labels.blocked(number(sequence.ticket), list(sequence.tickets.map(number)))
                    : sequence.selection === "ready"
                      ? labels.ready(sequence.tickets.map(number).join(", "))
                      : labels.noEligible(sequence.tickets.map(number).join(", "));
  async function resume() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/sequence/resume`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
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
            <span>{message}</span>
            {sequence.state === "paused" &&
              (sequence.reason === "tracker-unavailable" ||
                (sequence.reason === "no-eligible" && sequence.selection !== "ready")) && (
                <>
                  {labels.sentenceGap}
                  <span>{labels.fixTickets}</span>
                </>
              )}
          </span>
          {error && <span role="alert">{labels.resumeFailed}</span>}
        </ComposerBanner.Content>
        {sequence.state === "paused" && (
          <ComposerBanner.Actions>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void resume()}>
              {labels.resume}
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
