// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import type { Ticket } from "@stintwork/core";
import { ticketOrder } from "./ticket-order";

test("freezes the current round and orders tickets as dependencies resolve", () => {
  const ticket = (number: number, blockedBy: number[]): Ticket => ({
    number,
    blockedBy,
    status: "ready-for-agent",
    resolved: false,
    blocked: false,
    slug: String(number),
    title: String(number),
    path: String(number),
    body: "",
    comments: [],
  });
  const tickets = [ticket(2, [1]), ticket(3, []), ticket(1, [])];
  const result = ticketOrder(tickets);
  expect(result.round.map((entry) => entry.number)).toEqual([1, 3]);
  expect(result.order.map((entry) => entry.number)).toEqual([1, 2, 3]);
  expect(tickets.every((entry) => !entry.resolved)).toBe(true);
});
