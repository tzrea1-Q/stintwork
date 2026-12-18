// SPDX-License-Identifier: Apache-2.0
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "../../ui/Button";
import { ToggleGroup, ToggleGroupItem } from "../../ui/ToggleGroup";
import type { Ticket } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

export type TicketScope = "all" | "round" | "ticket";
export const ticketNumber = (number: number) => String(number).padStart(2, "0");

export function TicketScopeChoice({
  order,
  round,
  ticket,
  scope,
  setScope,
  t,
}: {
  order: Ticket[];
  round: Ticket[];
  ticket: number;
  scope: TicketScope;
  setScope: (scope: TicketScope) => void;
  t: Catalog;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const numbers = round.map((entry) => ticketNumber(entry.number)).join(", ");
  const selected =
    scope === "all"
      ? order
      : scope === "round"
        ? round
        : order.filter((entry) => entry.number === ticket);
  const choices: TicketScope[] = [
    "all",
    ...(round.length < order.length && round.length ? ["round" as const] : []),
    "ticket",
  ];
  return (
    <>
      {order.length > 1 && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={scope}
          onValueChange={(value) => {
            if (value) setScope(value as TicketScope);
          }}
          aria-label={t.conversation.nextStart.scopeLabel}
          className="max-w-full flex-wrap"
        >
          {choices.map((choice) => (
            <ToggleGroupItem
              key={choice}
              value={choice}
              className="bg-background/70 text-muted-foreground data-[state=on]:border-foreground/50 data-[state=on]:font-medium data-[state=on]:text-foreground"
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
      <Button
        size="xs"
        variant="ghost"
        className="-ms-2 text-muted-foreground"
        aria-expanded={open}
        aria-controls={`${id}-order`}
        onClick={() => setOpen(!open)}
      >
        {t.conversation.nextStart.executionOrder}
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
