// SPDX-License-Identifier: Apache-2.0

import type { Stint } from "@stintwork/core";

export function attemptHeaders(stint: Stint): Record<string, string> {
  const attempt = stint.recovery?.attempt;
  return attempt ? { "X-Stint-Attempt": attempt.id } : {};
}

export function postReply(stint: Stint, reply: { id: string; text: string }) {
  return fetch(`/api/stints/${encodeURIComponent(stint.id)}/replies`, {
    method: "POST",
    headers: { ...attemptHeaders(stint), "Content-Type": "application/json" },
    body: JSON.stringify(reply),
  });
}
