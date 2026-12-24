// SPDX-License-Identifier: Apache-2.0
import {
  activeStints,
  eligibleTickets,
  implementTicketGate,
  stageHistory,
  pausedTickets,
  type StintSummary,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  ticketStintLimit,
  ticketAttempts,
  ticketsForSelection,
  type Ticket,
} from "@stintwork/core";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { eventError, renderCoreText, ticketStatus } from "../i18n/language";
import { Button } from "../ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { SegmentedProgress } from "../ui/SegmentedProgress";
import { StatusChip, type Status } from "../ui/StatusChip";
import { SystemEvent } from "./timeline/SystemEvent";
import { ticketNumber } from "./requests/TicketScopeChoice";
import type { DrawerState } from "./useDrawerState";

export function canRetryTicket(state: DrawerState, ticketNumber: number | null): boolean {
  const { item, workflows } = state;
  if (
    ticketNumber === null ||
    !item.stage ||
    item.nextStart?.state === "starting" ||
    item.nextStart?.state === "uncertain"
  )
    return false;
  const history = stageHistory(item, workflows);
  if (history.some((stint) => stint.ticketMerge?.state === "blocked")) return false;
  if (activeStints(item).length >= ticketStintLimit) return false;
  const scope = item.nextStart?.targetStage === item.stage ? item.nextStart.scope : undefined;
  return eligibleTickets(ticketsForSelection(item, item.stage, workflows), scope).some(
    (ticket) => ticket.number === ticketNumber,
  );
}

export function TicketProgress({ state: { item, t, stage, workflows } }: { state: DrawerState }) {
  const scope = item.nextStart?.targetStage === item.stage ? item.nextStart?.scope : undefined;
  const history = stageHistory(item, workflows);
  const paused = pausedTickets(history, stage?.id ?? "", scope);
  const running = activeStints(item);
  const ticketGate = implementTicketGate(item, workflows);
  if (
    item.github ||
    stage?.column !== "implement" ||
    item.merged ||
    (!ticketGate &&
      !paused.size &&
      scope?.kind !== "round" &&
      running.length < 2 &&
      !item.stints.some((s) => s.ticketMerge))
  )
    return null;
  const blocker = ticketGate?.blocker;
  const labels = t.conversation.sequence;
  const attempts = history.filter((s) => !s.cause?.ticketResolution);
  const latest = ticketGate?.attempts ?? ticketAttempts(history, stage.id);
  const tickets = ticketsForSelection(item, item.stage, workflows);
  const resolved = new Set(tickets.filter((t) => t.resolved).map((t) => t.number));
  const verified = tickets.filter(
    (ticket) => ticket.resolved && latest.get(ticket.number)?.ticketMerge?.state === "verified",
  ).length;
  const pending = attempts.filter((s) => s.ticketMerge?.state === "pending").length;
  const blocked = attempts.find((s) => s.ticketMerge?.state === "blocked");
  function status(ticket: Ticket): [Status, string] {
    const live = running.find((s) => s.ticket === ticket.number);
    if (live) {
      const permissions = pendingStintPermissions(live);
      const plan = live.events.filter((event) => event.type === "plan").at(-1);
      if (permissions.some((p) => permissionPlanDetails(p.details)))
        return ["attention", labels.planWait];
      if (permissions.length) return ["attention", labels.permissionWait];
      if (live.turnStopped) return ["stopped", t.stints.statuses.interrupted];
      if (live.waiting && plan?.entries.some((entry) => entry.status !== "completed"))
        return ["attention", labels.planWait];
      if (live.waiting || pendingStintQuestions(live).length)
        return ["attention", labels.replyWait];
      return ["running", t.stints.statuses.running];
    }
    const previous = latest.get(ticket.number);
    const merge = previous?.ticketMerge;
    if (merge?.state === "blocked") return ["blocked", labels.mergeStopped];
    if (merge?.state === "pending") return ["attention", labels.pendingMerge];
    if (ticket.resolved && merge?.state === "verified") return ["success", labels.verified];
    if (paused.has(ticket.number)) return ["blocked", labels.paused];
    if (previous && previous.status !== "finished")
      return ["blocked", t.stints.statuses[previous.status]];
    if (!ticket.resolved && item.tickets.some((t) => t.number === ticket.number && t.resolved))
      return ["blocked", labels.unverified];
    if (ticket.blocked || ticket.blockedBy.some((n) => !resolved.has(n)))
      return ["stopped", t.stints.blocked];
    if (!ticket.resolved && scope?.kind === "round" && !scope.tickets.includes(ticket.number))
      return ["stopped", labels.outsideRound];
    return [
      ticket.resolved ? "success" : "stopped",
      ticketStatus(ticket.status, t, ticket.resolved),
    ];
  }
  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-3 px-4 py-1 text-xs tabular-nums text-muted-foreground sm:px-7"
      data-ticket-progress
    >
      <Popover>
        <PopoverTrigger asChild>
          <Button size="xs" variant="outline">
            {labels.progress}
            <ChevronDown aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-96" aria-label={labels.progress}>
          <ol className="divide-y divide-border">
            {[...tickets]
              .sort((a, b) => a.number - b.number)
              .map((ticket) => {
                const [tone, label] = status(ticket);
                const failure = paused.get(ticket.number);
                const dependencies = ticket.blockedBy.filter((n) => !resolved.has(n));
                return (
                  <li
                    key={ticket.path}
                    className="flex flex-wrap items-center gap-2 py-2"
                    data-ticket-number={ticket.number}
                  >
                    <span className="tabular-nums text-muted-foreground">
                      {ticketNumber(ticket.number)}
                    </span>
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {ticket.title}
                      {dependencies.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {t.stints.blockedBy} {dependencies.map(ticketNumber).join(", ")}
                        </span>
                      )}
                    </span>
                    <StatusChip status={tone}>{label}</StatusChip>
                    <RetainedTicket stint={latest.get(ticket.number)} t={t} />
                    {failure && (
                      <RetryTicket
                        key={failure.id}
                        stint={failure}
                        t={t}
                        disabled={
                          !canRetryTicket(
                            { item, t, stage, workflows } as DrawerState,
                            ticket.number,
                          )
                        }
                      />
                    )}
                  </li>
                );
              })}
          </ol>
        </PopoverContent>
      </Popover>
      <span>
        {labels.active} {running.length}/{ticketStintLimit}
      </span>
      <span>
        {labels.verified} {verified}/{item.tickets.length}
      </span>
      <div className="hidden w-20 sm:block">
        <SegmentedProgress
          value={verified}
          total={item.tickets.length}
          label={labels.verified}
          tone="success"
        />
      </div>
      {blocker && !pending && !blocked && !running.length && (
        <span className="text-blocked-foreground">{renderCoreText(blocker, blocker.text, t)}</span>
      )}
      {paused.size > 0 && (
        <span className="text-blocked-foreground">{labels.pausedCount(paused.size)}</span>
      )}
      {pending > 0 && (
        <span className="text-attention-foreground">
          {labels.pendingMerge} {pending}
        </span>
      )}
      {blocked?.ticket && (
        <span className="text-blocked-foreground">
          {labels.mergeStopped} · {ticketNumber(blocked.ticket)}
        </span>
      )}
    </div>
  );
}

export function RetryTicket({
  stint,
  t,
  disabled,
}: {
  stint: StintSummary;
  t: DrawerState["t"];
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const labels = t.conversation.sequence;
  if (!stint.ticket) return null;
  const number = ticketNumber(stint.ticket);
  const reason = stint.error
    ? eventError(stint.errorMessage, stint.error, t)
    : stint.handoffError
      ? eventError(stint.handoffErrorMessage, stint.handoffError, t)
      : stint.status === "preparation-failed"
        ? labels.startFailed(number)
        : stint.status === "failed"
          ? labels.failed(number)
          : labels.unresolvedEnd;
  async function retry() {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/stints", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workItem: stint.workItem,
          ticket: stint.ticket,
          retryStintId: stint.id,
          conversational: true,
        }),
      });
      if (response.ok) return;
      const result = await response.json();
      setError(
        result.reason
          ? eventError(result.reasonMessage, result.reason, t)
          : t.conversation.nextStart.retryFailed,
      );
    } catch {
      setError(t.conversation.nextStart.retryFailed);
    }
    setBusy(false);
  }
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 flex-1 wrap-anywhere text-xs text-muted-foreground">{reason}</span>
      <Button size="xs" variant="outline" disabled={busy || disabled} onClick={() => void retry()}>
        {labels.retryTicket(number)}
      </Button>
      {error && (
        <span role="alert" className="w-full wrap-anywhere text-xs text-blocked-foreground">
          {error}
        </span>
      )}
    </div>
  );
}

export function RetainedTicket({ stint, t }: { stint?: StintSummary; t: DrawerState["t"] }) {
  const merge = stint?.ticketMerge;
  if (!stint?.worktree || merge?.state !== "verified") return null;
  const labels = t.conversation.sequence;
  const resources = [
    ...(merge.retained ? [{ ...stint.worktree, stintId: stint.id, reason: merge.retained }] : []),
    ...(merge.retainedAttempts ?? []),
  ];
  return resources.map(({ stintId, path, branch, reason }) => (
    <SystemEvent
      key={stintId}
      className="w-full"
      label={reason === "branch" ? labels.keptBranch : labels.keptWorktree}
      warning
    >
      {stintId !== stint.id && <p>{t.conversation.closeStage.stintLabel(stintId)}</p>}
      <p>{labels.retention[reason]}</p>
      {reason !== "branch" && (
        <p>
          <code>{path}</code>
        </p>
      )}
      <p>
        <code>{branch}</code>
      </p>
    </SystemEvent>
  ));
}
