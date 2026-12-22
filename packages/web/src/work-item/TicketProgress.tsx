// SPDX-License-Identifier: Apache-2.0
import {
  activeStints,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  ticketStintLimit,
  type Ticket,
} from "@stintwork/core";
import { ChevronDown } from "lucide-react";
import { ticketStatus } from "../i18n/language";
import { Button } from "../ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { SegmentedProgress } from "../ui/SegmentedProgress";
import { StatusChip, type Status } from "../ui/StatusChip";
import { ticketNumber } from "./requests/TicketScopeChoice";
import type { DrawerState } from "./useDrawerState";

export function TicketProgress({ state: { item, t, stage } }: { state: DrawerState }) {
  const scope = item.nextStart?.scope;
  const running = activeStints(item);
  if (
    item.github ||
    stage?.column !== "implement" ||
    item.merged ||
    (scope?.kind !== "round" && running.length < 2 && !item.stints.some((s) => s.ticketMerge))
  )
    return null;
  const labels = t.conversation.sequence;
  const attempts = item.stints.filter((s) => s.stage === stage.id);
  const latest = new Map([...attempts].reverse().map((s) => [s.ticket, s]));
  const verified = item.tickets.filter(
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
    if (previous && previous.status !== "finished")
      return ["blocked", t.stints.statuses[previous.status]];
    if (ticket.blocked) return ["stopped", t.stints.blocked];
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
            {[...item.tickets]
              .sort((a, b) => a.number - b.number)
              .map((ticket) => {
                const [tone, label] = status(ticket);
                const dependencies = ticket.blockedBy.filter(
                  (n) =>
                    !item.tickets.some((t) => t.number === n && t.resolved) ||
                    latest.get(n)?.ticketMerge?.state === "pending" ||
                    latest.get(n)?.ticketMerge?.state === "blocked",
                );
                return (
                  <li
                    key={ticket.path}
                    className="flex items-center gap-2 py-2"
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
