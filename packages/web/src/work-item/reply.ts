// SPDX-License-Identifier: Apache-2.0

export function postReply(stintId: string, reply: { id: string; text: string }) {
  return fetch(`/api/stints/${encodeURIComponent(stintId)}/replies`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(reply),
  });
}
