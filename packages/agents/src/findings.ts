// SPDX-License-Identifier: Apache-2.0
import { isFindingContent, type ReviewFinding } from "@stintwork/core";
import type { AfterTurnRequest } from "./after-turn.js";

export const findingsFormat = `Reply with one Markdown block per finding, using exactly this format:
## Finding
Axis: Standards or Spec
Severity: blocker, major, minor or nit
Path: repository-relative file path
Line: positive new-side line number
Title: short finding title
### Body
Explain the finding and why it matters. The body may contain Markdown.

Repeat the block for each finding. If there are none, reply with exactly "No findings".`;

export const findingsRequest: AfterTurnRequest = {
  name: "Findings",
  prompt: `The Review stint's work turn has ended. Report the review findings, not the handoff. Do not continue implementation.\n\n${findingsFormat}`,
  parse: parseFindings,
  resultField: "findings",
  errorField: "findingsError",
  rawReplyField: "findingsRawReply",
  firstRawReplyField: "findingsFirstRawReply",
  repair: (text) =>
    `The findings report could not be read: ${explainFindings(text)}. Please correct it.\n\n${findingsFormat}`,
  parseError: "stint.findingsRepairFailed",
};

export function explainFindings(text: string): string {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/^## Finding\s*$/m)
    .slice(1);
  if (!blocks.length) return "no Finding block or explicit No findings";
  for (const [index, block] of blocks.entries()) {
    const fields = ["Axis", "Severity", "Path", "Line", "Title"];
    for (const field of fields) {
      const value = new RegExp(`^${field}:[ \\t]*(.*)$`, "im").exec(block)?.[1]?.trim();
      if (!value) return `block ${index + 1}: missing ${field} line`;
      if (field === "Axis" && !/^(Standards|Spec)$/i.test(value))
        return `block ${index + 1}: invalid Axis`;
      if (field === "Severity" && !/^(blocker|major|minor|nit)$/i.test(value))
        return `block ${index + 1}: invalid Severity`;
      if (field === "Line" && !/^L?[1-9]\d*(?:-[1-9]\d*)?$/i.test(value))
        return `block ${index + 1}: invalid Line`;
    }
    if (!/^### Body[ \t]*\n\s*\S/im.test(block)) return `block ${index + 1}: missing or empty Body`;
    if (!parseFindings(`## Finding\n${block}`))
      return `block ${index + 1}: invalid fields or field order`;
  }
  return "contradictory or malformed report";
}

export function parseFindings(text: string): Omit<ReviewFinding, "id">[] | null {
  const blocks: string[][] = [];
  let fence = "";
  let noFindings = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!fence && /^## Finding\s*$/.test(line)) blocks.push([]);
    else if (!fence && /^No findings\s*$/i.test(line)) {
      if (noFindings || blocks.length) return null;
      noFindings = true;
    } else if (noFindings && line.trim()) return null;
    else if (blocks.length) blocks.at(-1)?.push(line);
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = "";
    }
  }
  if (noFindings) return blocks.length ? null : [];
  if (!blocks.length || fence) return null;
  const findings: Omit<ReviewFinding, "id">[] = [];
  for (const lines of blocks) {
    const match =
      /^\s*Axis:[ \t]+(Standards|Spec)[ \t]*\n(?:[ \t]*\n)*Severity:[ \t]+(blocker|major|minor|nit)[ \t]*\n(?:[ \t]*\n)*Path:[ \t]+([^\n]+)\n(?:[ \t]*\n)*Line:[ \t]+L?([1-9]\d*)(?:-[1-9]\d*)?[ \t]*\n(?:[ \t]*\n)*Title:[ \t]+([^\n]+)\n(?:[ \t]*\n)*### Body[ \t]*\n([\s\S]+)$/i.exec(
        lines.join("\n").trim(),
      );
    if (!match) return null;
    const finding = {
      axis: match[1].toLowerCase() === "spec" ? "Spec" : "Standards",
      severity: match[2].toLowerCase(),
      path: match[3].trim(),
      line: Number(match[4]),
      title: match[5].trim(),
      body: match[6].trim(),
    };
    if (!isFindingContent(finding)) return null;
    findings.push(finding);
  }
  return findings;
}
