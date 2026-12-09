// SPDX-License-Identifier: Apache-2.0
import { stageCloseInstruction, type BriefHandoff } from "@stintwork/core";
import type { AfterTurnRequest } from "./after-turn.js";

export type AgentHandoff = Pick<BriefHandoff, "stoppedAt" | "unresolved" | "nextStep">;

export const handoffPrompt = `${stageCloseInstruction}

The stint's work turn has ended. Give a handoff for the next stint, including any uncommitted state. Do not continue implementation. Keep the following headings in English exactly; write their content in the developer's language. Reply with exactly these three Markdown sections, in this order, and no surrounding text:
## Where I stopped
## Unresolved
## Suggested next
Unresolved means questions the developer must answer before the next stage starts. Leave it empty when there are none; status notes such as awaiting approval do not belong there. Write a nonempty account under the other headings.`;

export const handoffRequest: AfterTurnRequest = {
  name: "Handoff",
  prompt: handoffPrompt,
  parse: parseHandoff,
  resultField: "handoff",
  errorField: "handoffError",
  parseError: "Handoff did not contain the required Markdown sections.",
};

export function parseHandoff(text: string): AgentHandoff | null {
  const sections: { heading: string; lines: string[] }[] = [];
  let fence = "";
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const heading = !fence && /^## (.+?)\s*$/.exec(line)?.[1];
    // A preamble before the handoff ("Let me check the worktree first.") is ignored.
    if (heading === "Where I stopped") sections.length = 0;
    if (heading) sections.push({ heading, lines: [] });
    else if (sections.length) sections.at(-1)?.lines.push(line);
    else if (line.trim()) continue;
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = "";
    }
  }
  if (
    sections.map(({ heading }) => heading).join("|") !== "Where I stopped|Unresolved|Suggested next"
  )
    return null;
  const [stoppedAt, unresolved, nextStep] = sections.map(({ lines }) => lines.join("\n").trim());
  return stoppedAt && nextStep ? { stoppedAt, unresolved, nextStep } : null;
}
