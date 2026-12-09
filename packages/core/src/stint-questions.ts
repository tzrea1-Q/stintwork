// SPDX-License-Identifier: Apache-2.0
import type { Stint, StintEvent } from "./stints.js";

export function pendingStintQuestions(stint: Stint) {
  const pending = new Map<string, Extract<StintEvent, { type: "question_request" }>>();
  if (
    stint.status !== "running" ||
    ["suspending", "suspended", "fallback"].includes(stint.recovery?.state ?? "")
  )
    return [];
  for (const event of stint.events) {
    if (event.type === "question_request") pending.set(event.requestId, event);
    if (event.type === "question_answer") pending.delete(event.requestId);
  }
  return [...pending.values()];
}
