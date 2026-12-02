// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code packages/client-runtime/src/work-log/presentation.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { StintEvent } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

export function liveThoughtLine(markdown: string): string {
  const heading = /^\s*\*\*([^*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/.exec(markdown)?.[1];
  const text = (heading ?? markdown)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/`+|\*\*|~~/g, "")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
  if (heading !== undefined) return text;
  const end = /[.?!]["'”’)]?(?=\s)|[。！？]["'”’）」』]?/.exec(text);
  return end ? text.slice(0, end.index + end[0].length) : text;
}

type ToolAction = "execute" | "edit" | "read" | "other";

export function resolveWorkEntryToolPresentation(
  event: Extract<StintEvent, { type: "tool_call" }>,
): { action: ToolAction; failed: boolean } {
  const kind = event.kind;
  const action =
    kind === "execute"
      ? "execute"
      : kind === "edit" || kind === "delete" || kind === "move"
        ? "edit"
        : kind === "read" || kind === "search"
          ? "read"
          : "other";
  return { action, failed: event.status === "failed" };
}

export function toolGroupAction(event: Extract<StintEvent, { type: "tool_call" }>): ToolAction {
  return resolveWorkEntryToolPresentation(event).action;
}

export function summarizeToolGroup(events: readonly StintEvent[], t: Catalog): string {
  const counts = { execute: 0, edit: 0, read: 0, other: 0, thought: 0 };
  const edits = new Set<string>();
  for (const event of events) {
    if (event.type === "thought") counts.thought++;
    else if (event.type === "file_edit") edits.add(event.path);
    else if (event.type === "tool_call") counts[toolGroupAction(event)]++;
    else if (event.type === "plan") counts.other++;
  }
  counts.edit = Math.max(counts.edit, edits.size);
  const labels = (["execute", "edit", "read", "other"] as const)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => t.timeline[kind](counts[kind]));
  return labels.length ? labels.join(" · ") : t.timeline.thoughts(counts.thought);
}

// Prefer the command or file location retained from the tool input.
export function liveWorkEntryLabel(
  entry: Extract<StintEvent, { type: "tool_call" | "file_edit" }>,
  worktreePath: string | undefined,
  t: Catalog,
): string {
  if (entry.type === "tool_call" && entry.command?.trim()) return entry.command.trim();
  const path = entry.type === "file_edit" ? entry.path : entry.locations?.[0]?.path;
  if (
    path &&
    (entry.type === "file_edit" || ["read", "edit", "delete", "move"].includes(entry.kind ?? ""))
  ) {
    const normalized = path.replaceAll("\\", "/");
    const root = worktreePath?.replaceAll("\\", "/").replace(/\/+$/, "");
    const windows = /^[A-Za-z]:\//.test(root ?? "");
    const compare = windows ? normalized.toLowerCase() : normalized;
    const prefix = windows ? root?.toLowerCase() : root;
    const relative =
      prefix && compare.startsWith(`${prefix}/`)
        ? normalized.slice(prefix.length + 1)
        : normalized.replace(/^\.\//, "");
    return entry.type === "tool_call" && entry.kind === "read"
      ? t.timeline.readingFile(relative)
      : relative;
  }
  return entry.type === "tool_call"
    ? entry.title?.trim() || t.timeline.liveAction
    : path || t.timeline.liveAction;
}
