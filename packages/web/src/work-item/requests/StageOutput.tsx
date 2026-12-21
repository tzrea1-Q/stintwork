// SPDX-License-Identifier: Apache-2.0
import { markdownBody, markdownSection, plainParagraph } from "@stintwork/core";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { ticketStatus } from "../../i18n/language";
import { Markdown } from "../../ui/Markdown";
import type { DrawerState } from "../useDrawerState";

export function StageOutput({ state }: { state: DrawerState }) {
  const { item, t, stage } = state;
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const labels = t.conversation.gateOutput;
  if (stage?.gate === "spec" && item.spec) {
    const title = item.spec.text.match(/^\s*#\s+(.+)$/m)?.[1] ?? item.title;
    const solution = plainParagraph(markdownSection(item.spec.text, "Solution"));
    return (
      <div className="ps-9 sm:ps-8">
        <strong>{title}</strong>
        {solution && <p className="line-clamp-4 text-muted-foreground">{solution}</p>}
        <button
          type="button"
          className="underline"
          onClick={() => window.dispatchEvent(new Event("stintwork:open-spec"))}
        >
          {labels.viewSpec}
        </button>
      </div>
    );
  }
  if (stage?.gate !== "tickets" || !item.tickets.length) return null;
  const startable = (ticket: (typeof item.tickets)[number]) =>
    !ticket.resolved && !ticket.blocked && ticket.status === "ready-for-agent";
  return (
    <div className="ps-9 sm:ps-8">
      <p className="pb-1 text-muted-foreground">
        {labels.summary(item.tickets.length, item.tickets.filter(startable).length)}
      </p>
      <ol aria-label={t.stints.tickets}>
        {item.tickets.map((ticket) => {
          const expanded = open.has(ticket.number);
          const excerpt = plainParagraph(markdownSection(ticket.body, "What to build"));
          return (
            <li key={ticket.number} className="border-t border-border py-2">
              <button
                type="button"
                aria-expanded={expanded}
                className="group flex w-full items-start gap-1 rounded-sm px-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                onClick={() =>
                  setOpen((previous) => {
                    const next = new Set(previous);
                    if (next.has(ticket.number)) next.delete(ticket.number);
                    else next.add(ticket.number);
                    return next;
                  })
                }
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground group-aria-expanded:rotate-90"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap gap-x-2">
                    <strong className="min-w-0 break-words">
                      {state.ticketNumber(ticket.number)} · {ticket.title}
                    </strong>
                    <span className="ms-auto text-muted-foreground">
                      {startable(ticket)
                        ? labels.canStart
                        : !ticket.resolved && ticket.blockedBy.length
                          ? labels.blockedBy(ticket.blockedBy.map(state.ticketNumber).join(", "))
                          : ticketStatus(ticket.status, t, ticket.resolved)}
                    </span>
                  </span>
                  {excerpt && (
                    <span className="block truncate text-muted-foreground">{excerpt}</span>
                  )}
                </span>
              </button>
              {expanded && (
                <div className="ps-5 pt-1">
                  <Markdown>{markdownBody(ticket.body)}</Markdown>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
