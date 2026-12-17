// SPDX-License-Identifier: Apache-2.0
import { selectNextTicket, type Ticket } from "@stintwork/core";

export function ticketOrder(tickets: readonly Ticket[]) {
  const remaining = tickets.map((ticket) => ({ ...ticket }));
  const round = remaining
    .filter(
      (ticket) =>
        selectNextTicket(remaining, { kind: "ticket", ticket: ticket.number }).kind === "ready",
    )
    .sort((a, b) => a.number - b.number);
  const order: Ticket[] = [];
  while (true) {
    const selected = selectNextTicket(remaining);
    if (selected.kind !== "ready") break;
    const ticket = remaining.find((entry) => entry.number === selected.ticket);
    if (!ticket) break;
    order.push({ ...ticket });
    ticket.resolved = true;
  }
  return { round, order };
}
