// SPDX-License-Identifier: Apache-2.0

import { pausedTickets, sequenceStatus } from "@stintwork/core";
import { CircleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";
import { eventError } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { RetryTicket } from "../TicketProgress";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";
import {
  RecordedTicketScope,
  TicketScopeChoice,
  ticketNumber,
  useTicketScope,
} from "./TicketScopeChoice";
import { sequenceMessage } from "./sequence-message";

export function SequenceBanner({ state, pager }: { state: DrawerState; pager?: ReactNode }) {
  const { item, t } = state;
  const [busy, setBusy] = useState(false);
  const unavailable =
    item.sequence?.state === "paused" && item.sequence.reason === "tracker-unavailable";
  const choice = useTicketScope(unavailable ? [] : (item.tickets ?? []));
  const [error, setError] = useState<
    "changed" | "resumeFailed" | "verifyFailed" | "retryResolutionFailed" | "stillPaused"
  >();
  const sequence = item.sequence;
  if (!sequence || (sequence.state !== "waiting" && sequence.state !== "paused")) return null;
  if (sequence.state === "paused" && sequence.reason === "start-failed") return null;
  const labels = t.conversation.sequence;
  const { order, ticket, numbers, scope } = choice;
  // With only paused tickets left, another blanket authorization cannot make progress.
  const paused =
    item.stage && !item.github ? pausedTickets(item.stints ?? [], item.stage) : undefined;
  const retry =
    sequence.state === "paused" &&
    (sequence.reason === "stint-ended" || sequence.reason === "stint-failed") &&
    choice.round.length > 0 &&
    choice.round.every((entry) => paused?.has(entry.number))
      ? paused?.get(sequence.ticket)
      : undefined;
  const exhausted =
    sequence.state === "paused" &&
    (sequence.reason === "round-done" || sequence.reason === "ticket-done");
  const next =
    sequence.state === "paused" &&
    (exhausted || sequence.reason === "stint-ended" || sequence.reason === "stint-failed") &&
    !order.length &&
    item.tickets?.length
      ? sequenceStatus(item.tickets, [])
      : undefined;
  const merging = sequence.state === "paused" && sequence.reason === "awaiting-merge";
  const blocked = sequence.state === "paused" && sequence.reason === "merge-blocked";
  const message = sequenceMessage(sequence, labels);
  const attempt = blocked ? sequence.conflict?.resolution : undefined;
  const resolving = attempt?.state === "waiting" || attempt?.state === "running";
  const resolver =
    attempt && attempt.state !== "waiting"
      ? item.stints.find((s) => s.id === attempt.id)
      : undefined;
  async function verify(stintId: string, resolutionId?: string) {
    const failure = resolutionId ? "retryResolutionFailed" : "verifyFailed";
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stintId)}/ticket-merge/${resolutionId ? "retry" : "verify"}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ resolutionId }),
        },
      );
      if (!response.ok) setError(failure);
      else if (!resolutionId && !(await response.json()).verified) setError("stillPaused");
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function resume() {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/sequence/resume`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            scope: choice.request,
          }),
        },
      );
      if (response.ok) return;
      const result = await response.json();
      setError(result.code === "invalid-scope" ? "changed" : "resumeFailed");
    } catch {
      setError("resumeFailed");
    }
    setBusy(false);
  }
  const banner = (
    <ComposerBanner.Root
      detached={!item.activeStint}
      variant={sequence.state === "paused" && !merging ? "warning" : "default"}
      density="spacious"
      role="status"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          <CircleAlert />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-0.5">
          <span className="text-base font-medium text-foreground">
            {sequence.state === "waiting"
              ? labels.waitingTitle
              : merging
                ? labels.mergeTitle
                : labels.pausedTitle}
          </span>
          <span className="text-muted-foreground">
            {sequence.state === "paused" &&
            !order.length &&
            (sequence.reason === "tracker-unavailable" ||
              (sequence.reason === "no-eligible" && sequence.selection !== "ready"))
              ? labels.withFix(message)
              : message}
          </span>
          {blocked && sequence.conflict && (
            <div className="grid min-w-0 max-w-full gap-2 wrap-anywhere">
              {attempt && (
                <p>
                  {labels.resolution[attempt.state]}{" "}
                  {attempt.state !== "waiting" && t.conversation.closeStage.stintLabel(attempt.id)}
                </p>
              )}
              {attempt && attempt.state !== "waiting" && attempt.error && (
                <p>
                  {eventError(
                    resolver?.errorMessage ?? resolver?.handoffErrorMessage,
                    attempt.error,
                    t,
                  )}
                </p>
              )}
              {!resolving && (
                <>
                  <p>{labels.mergeProblems[sequence.conflict.problem]}</p>
                  <p className="text-muted-foreground">{labels.manualMerge}</p>
                </>
              )}
              <div className="grid gap-1 font-mono text-xs">
                <span>{item.worktreePath}</span>
                <span>
                  {sequence.branch} · {sequence.conflict.tip}
                </span>
                <span>
                  → {sequence.target} · {sequence.conflict.before}
                </span>
              </div>
              <span className="whitespace-pre-wrap">{sequence.paths.join("\n")}</span>
              {!resolving && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => sequence.conflict && void verify(sequence.conflict.stintId)}
                  >
                    {labels.verifyMerge}
                  </Button>
                  {attempt && sequence.conflict.problem === "unfinished" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        sequence.conflict && void verify(sequence.conflict.stintId, attempt.id)
                      }
                    >
                      {labels.retryResolution}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {blocked && !sequence.conflict && (
            <span className="max-w-full whitespace-pre-wrap [overflow-wrap:anywhere]">
              {`${sequence.branch} → ${sequence.target}\n${sequence.paths.join("\n") || sequence.error}`}
            </span>
          )}
          <RecordedTicketScope state={state} />
          {sequence.state === "paused" &&
            (exhausted || (sequence.reason === "no-eligible" && sequence.selection !== "ready")) &&
            order.length > 0 && <span>{labels.authorizeNext}</span>}
          {next?.state === "paused" && <span>{labels.withFix(sequenceMessage(next, labels))}</span>}
          {retry && (
            <RetryTicket
              key={retry.id}
              stint={retry}
              t={t}
              disabled={!choice.round.some((entry) => entry.number === retry.ticket)}
            />
          )}
          {!retry && sequence.state === "paused" && !merging && !blocked && order.length > 0 && (
            <TicketScopeChoice choice={choice} local={!item.github} t={t} />
          )}
          {error && <span role="alert">{labels[error]}</span>}
        </ComposerBanner.Content>
        {pager && <ComposerBanner.Actions>{pager}</ComposerBanner.Actions>}
        {!retry &&
          sequence.state === "paused" &&
          !merging &&
          !blocked &&
          next?.state !== "done" && (
            <ComposerBanner.Actions>
              <Button
                variant="primary"
                size="sm"
                className="h-auto min-h-7 whitespace-normal"
                disabled={busy || choice.stale || order.length === 0}
                onClick={() => void resume()}
              >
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
