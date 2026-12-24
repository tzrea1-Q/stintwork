// SPDX-License-Identifier: Apache-2.0
import type { Catalog } from "./i18n/en";

export function sourceLabel(
  t: Catalog,
  ticket: number | null | undefined,
  stintId: string | undefined,
  github: boolean,
  resolving = false,
) {
  return [
    ticket != null && t.stints.briefTicket(ticket, github),
    resolving && t.conversation.sequence.resolving,
    stintId && t.conversation.closeStage.stintLabel(stintId),
  ]
    .filter(Boolean)
    .join(" · ");
}
