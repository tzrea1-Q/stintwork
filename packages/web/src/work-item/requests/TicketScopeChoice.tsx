// SPDX-License-Identifier: Apache-2.0
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "../../ui/Button";
import { ToggleGroup, ToggleGroupItem } from "../../ui/ToggleGroup";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/Select";
import { ticketOrder } from "./ticket-order";
import type { DrawerState } from "../useDrawerState";
import { ticketsForSelection, type Ticket, type TicketScope } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

export const ticketNumber = (number: number) => String(number).padStart(2, "0");

export function useTicketScope(tickets: Ticket[]) {
  const { order, round } = ticketOrder(tickets);
  const [scope, setScope] = useState<TicketScope["kind"]>("all");
  const [chosen, setChosen] = useState<number>();
  const ticket = chosen ?? round[0]?.number;
  const members = round.map((entry) => entry.number);
  const numbers = members.map(ticketNumber).join(", ");
  const stale = scope === "ticket" && !members.includes(ticket);
  const request =
    scope === "ticket"
      ? { kind: scope, ticket }
      : scope === "round"
        ? { kind: scope, tickets: members }
        : { kind: scope };
  function choose(next: TicketScope["kind"]) {
    if (next === "ticket") setChosen(ticket);
    setScope(next);
  }
  return { order, round, scope, ticket, numbers, request, stale, choose, setChosen };
}

export function RecordedTicketScope({ state: { item, t, workflows } }: { state: DrawerState }) {
  const scope = item.nextStart?.targetStage === item.stage ? item.nextStart?.scope : undefined;
  if (!scope || item.github) return null;
  const labels = t.conversation.sequence;
  const authorized =
    scope.kind === "round"
      ? t.conversation.nextStart.scopeRound(scope.tickets.map(ticketNumber).join(", "))
      : scope.kind === "ticket"
        ? t.conversation.nextStart.scopeTicket(ticketNumber(scope.ticket))
        : labels.all;
  const unavailable =
    item.sequence?.state === "paused" && item.sequence.reason === "tracker-unavailable";
  const remaining = ticketsForSelection(item, item.stage, workflows)
    .filter(
      (entry) =>
        !entry.resolved ||
        (item.sequence?.state === "paused" &&
          (item.sequence.reason === "awaiting-merge" || item.sequence.reason === "merge-blocked") &&
          item.sequence.ticket === entry.number),
    )
    .map((entry) => entry.number)
    .sort((a, b) => a - b)
    .map(ticketNumber);
  return (
    <span className="block text-muted-foreground tabular-nums">
      {labels.authorized} · {authorized}
      {!unavailable && (
        <span className="block">
          {labels.remaining} · {remaining.join(", ") || labels.none}
        </span>
      )}
    </span>
  );
}

export function TicketScopeChoice({
  choice,
  t,
  local,
}: {
  choice: ReturnType<typeof useTicketScope>;
  t: Catalog;
  local: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { order, round, ticket, numbers, scope, choose, setChosen, stale } = choice;
  const current = round.find((entry) => entry.number === ticket);
  const title = current ? `${ticketNumber(ticket)} · ${current.title}` : ticketNumber(ticket);
  const selected =
    scope === "all"
      ? local
        ? [
            ...round,
            ...order
              .filter((entry) => !round.some((ready) => ready.number === entry.number))
              .sort((a, b) => a.number - b.number),
          ]
        : order
      : scope === "round"
        ? round
        : order.filter((entry) => entry.number === ticket);
  const choices: TicketScope["kind"][] = [
    "all",
    ...((local || round.length < order.length) && round.length ? ["round" as const] : []),
    "ticket",
  ];
  return (
    <>
      {local && (
        <span className="tabular-nums">
          {t.conversation.sequence.eligible} · {numbers}
        </span>
      )}
      {local && scope !== "ticket" && (
        <span>
          {scope === "all"
            ? t.conversation.nextStart.parallelAll
            : t.conversation.nextStart.parallelRound}
        </span>
      )}
      {(local || order.length > 1) && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={scope}
          onValueChange={(value) => {
            if (value) choose(value as TicketScope["kind"]);
          }}
          aria-label={t.conversation.nextStart.scopeLabel}
          className="max-w-full flex-wrap"
        >
          {choices.map((choice) => (
            <ToggleGroupItem
              key={choice}
              value={choice}
              className="h-auto min-h-7 max-w-full whitespace-normal bg-background/70 text-muted-foreground data-[state=on]:border-foreground/50 data-[state=on]:font-medium data-[state=on]:text-foreground"
            >
              {choice === "all"
                ? t.conversation.nextStart.scopeAll(order.length)
                : choice === "round"
                  ? t.conversation.nextStart.scopeRound(numbers)
                  : t.conversation.nextStart.scopeTicket(ticketNumber(ticket))}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {local && scope === "ticket" && (
        <Select value={String(ticket)} onValueChange={(value) => setChosen(Number(value))}>
          <SelectTrigger
            aria-label={t.conversation.sequence.chooseTicket}
            title={title}
            className="max-w-full"
          >
            <SelectValue>{title}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {round.map((entry) => (
              <SelectItem key={entry.number} value={String(entry.number)}>
                {`${ticketNumber(entry.number)} · ${entry.title}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {stale && <span role="alert">{t.conversation.sequence.changed}</span>}
      <Button
        size="xs"
        variant="ghost"
        className="-ms-2 text-muted-foreground"
        aria-expanded={open}
        aria-controls={`${id}-order`}
        onClick={() => setOpen(!open)}
      >
        {local ? t.conversation.nextStart.included : t.conversation.nextStart.executionOrder}
        <ChevronDown className={open ? "rotate-180" : ""} />
      </Button>
      {open && (
        <ol
          id={`${id}-order`}
          className="max-h-48 w-full overflow-y-auto rounded-lg border border-border bg-muted/30"
        >
          {selected.map((entry) => (
            <li key={entry.number} className="flex min-w-0 gap-2 px-3 py-1 text-sm">
              <span className="tabular-nums text-muted-foreground">
                {ticketNumber(entry.number)}
              </span>{" "}
              <span className="truncate" title={entry.title}>
                {entry.title}
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
