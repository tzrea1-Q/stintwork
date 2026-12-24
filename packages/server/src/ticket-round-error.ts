// SPDX-License-Identifier: Apache-2.0
import type { TicketRoundReason } from "@stintwork/core";
// Only Stintwork-authored recovery checks use this type; tool diagnostics stay verbatim.
export class TicketRoundError extends Error {
  readonly args: string[];
  constructor(
    readonly reason: TicketRoundReason,
    message: string,
    ...args: string[]
  ) {
    super(message);
    this.args = args;
  }
}
