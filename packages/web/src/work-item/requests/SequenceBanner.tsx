// SPDX-License-Identifier: Apache-2.0

import {
  stageHistory,
  pausedTickets,
  sequenceStatus,
  ticketsForSelection,
  type StintSummary,
  type Stint,
  pendingStintQuestions,
  pendingStintPermissions,
} from "@stintwork/core";
import { CircleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";
import { eventError } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { canRetryTicket, RetryTicket } from "../TicketProgress";
import { ComposerBanner } from "../ComposerBanner";
import type { DrawerState } from "../useDrawerState";
import {
  RecordedTicketScope,
  TicketScopeChoice,
  ticketNumber,
  useTicketScope,
} from "./TicketScopeChoice";
import { sequenceMessage } from "./sequence-message";
import { MessageExcerpt } from "./MessageExcerpt";

export function SequenceBanner({
  state,
  pager,
  failedTicket,
  waitingStint,
  onAccept,
}: {
  state: DrawerState;
  waitingStint?: Stint;
  onAccept?: (text: string) => void;
  pager?: ReactNode;
  failedTicket?: StintSummary;
}) {
  const { item, t } = state;
  const [busy, setBusy] = useState(false);
  const unavailable =
    item.sequence?.state === "paused" && item.sequence.reason === "tracker-unavailable";
  const tickets =
    unavailable || !item.tickets ? [] : ticketsForSelection(item, item.stage, state.workflows);
  const choice = useTicketScope(tickets);
  const [error, setError] = useState<
    "changed" | "resumeFailed" | "verifyFailed" | "retryResolutionFailed" | "stillPaused"
  >();
  const sequence =
    waitingStint?.ticket != null
      ? { state: "waiting" as const, ticket: waitingStint.ticket }
      : failedTicket?.ticket
        ? {
            state: "paused" as const,
            reason:
              failedTicket.status === "finished" || failedTicket.status === "stopped"
                ? ("stint-ended" as const)
                : ("stint-failed" as const),
            ticket: failedTicket.ticket,
          }
        : item.sequence;
  if (!sequence || (sequence.state !== "waiting" && sequence.state !== "paused")) return null;
  if (sequence.state === "paused" && sequence.reason === "start-failed") return null;
  const labels = t.conversation.sequence;
  const { order, ticket, numbers, scope } = choice;
  // With only paused tickets left, another blanket authorization cannot make progress.
  const paused =
    item.stage && !item.github
      ? pausedTickets(stageHistory(item, state.workflows), item.stage)
      : undefined;
  const retry =
    sequence.state === "paused" &&
    (sequence.reason === "stint-ended" || sequence.reason === "stint-failed") &&
    (failedTicket ||
      (choice.round.length > 0 && choice.round.every((entry) => paused?.has(entry.number))))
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
      ? sequenceStatus(tickets, [])
      : undefined;
  const merging = sequence.state === "paused" && sequence.reason === "awaiting-merge";
  const blocked = sequence.state === "paused" && sequence.reason === "merge-blocked";
  const message = sequenceMessage(
    sequence,
    labels,
    failedTicket ??
      (sequence.state === "paused" && "ticket" in sequence && sequence.ticket !== undefined
        ? paused?.get(sequence.ticket)
        : undefined),
  );
  const evidence = blocked ? (sequence.conflict ?? sequence.verification) : undefined;
  const attempt = evidence?.resolution;
  const resolving = attempt?.state === "waiting" || attempt?.state === "running";
  const resolver =
    attempt && attempt.state !== "waiting"
      ? item.stints.find((s) => s.id === attempt.id)
      : undefined;
  const diagnostic = resolver?.errorMessage ?? resolver?.handoffErrorMessage;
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
                : failedTicket
                  ? labels.ticketPaused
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
          {sequence.state === "waiting" && (waitingStint ?? item.activeStint)?.events && (
            <MessageExcerpt
              stint={(waitingStint ?? item.activeStint)!}
              label={t.conversation.viewFullMessage}
            />
          )}
          {waitingStint?.ticket != null &&
            waitingStint.waiting &&
            !waitingStint.finishing &&
            !item.recoveryCleanupBlocked &&
            !pendingStintQuestions(waitingStint).length &&
            !pendingStintPermissions(waitingStint).length &&
            item.tickets?.some(
              (entry) => entry.number === waitingStint.ticket && !entry.resolved,
            ) &&
            onAccept && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onAccept(labels.acceptReply(ticketNumber(waitingStint.ticket!)))}
              >
                {labels.acceptTicket(ticketNumber(waitingStint.ticket))}
              </Button>
            )}
          {blocked && evidence && (
            <div className="grid min-w-0 max-w-full gap-2 wrap-anywhere">
              {attempt && (
                <p>
                  {labels.resolution[attempt.state]}{" "}
                  {attempt.state !== "waiting" && t.conversation.closeStage.stintLabel(attempt.id)}
                </p>
              )}
              {diagnostic && attempt && attempt.state !== "waiting" && attempt.error && (
                <p>{eventError(diagnostic, attempt.error, t)}</p>
              )}
              {!resolving && (
                <>
                  <p>{labels.mergeProblems[evidence.problem]}</p>
                  {evidence.problem !== "confirmation" && (
                    <p className="text-muted-foreground">
                      {sequence.conflict ? labels.manualMerge : labels.manualLanding}
                    </p>
                  )}
                </>
              )}
              <div className="grid gap-1 font-mono text-xs">
                <span>{item.worktreePath}</span>
                <span>
                  {sequence.branch} · {evidence.tip}
                </span>
                <span>
                  → {sequence.target} · {evidence.before}
                </span>
              </div>
              <span className="whitespace-pre-wrap">{sequence.paths.join("\n")}</span>
              {!resolving && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void verify(evidence.stintId)}
                  >
                    {labels.verifyMerge}
                  </Button>
                  {attempt && evidence.problem === "unfinished" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void verify(evidence.stintId, attempt.id)}
                    >
                      {labels.retryResolution}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {blocked && (
            <>
              {!evidence && (
                <span className="max-w-full whitespace-pre-wrap wrap-anywhere">
                  {labels.mergeProblems.unavailable}
                  {"\n"}
                  {sequence.branch} → {sequence.target}
                  {"\n"}
                  {sequence.paths.join("\n")}
                </span>
              )}
              <details className="max-w-full wrap-anywhere">
                <summary className="cursor-pointer">{labels.mergeDetails}</summary>
                <div className="whitespace-pre-wrap font-mono text-xs">
                  {[sequence.error, attempt && attempt.state !== "waiting" && attempt.error]
                    .filter(Boolean)
                    .join("\n")}
                </div>
              </details>
            </>
          )}
          <RecordedTicketScope state={state} />
          {sequence.state === "paused" &&
            (exhausted || (sequence.reason === "no-eligible" && sequence.selection !== "ready")) &&
            order.length > 0 && <span>{labels.authorizeNext}</span>}
          {next?.state === "paused" && <span>{labels.withFix(sequenceMessage(next, labels))}</span>}
          {retry && <span>{t.conversation.closeStage.stintLabel(retry.id)}</span>}
          {retry && (
            <RetryTicket
              key={retry.id}
              stint={retry}
              t={t}
              disabled={!canRetryTicket(state, retry.ticket)}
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
                    ? labels.continueAll(order.length, !!item.github)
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
