// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code packages/client-runtime/src/work-log/presentation.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code packages/client-runtime/src/work-log/commandLabel.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { StintEvent } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

export function liveThoughtLine(markdown: string): string {
  return markdown
    .trimStart()
    .split(/\r?\n/, 1)[0]
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/, "")
    .replace(/`+|\*\*|~~/g, "")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, "$1$2")
    .trim();
}

export type ToolAction = "execute" | "edit" | "read" | "other";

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

export function toolGroupSummaryParts(events: readonly StintEvent[]) {
  const counts = { execute: 0, edit: 0, read: 0, other: 0, thought: 0 };
  const edits = new Set<string>();
  const order: ToolAction[] = [];
  for (const event of events) {
    if (event.type === "thought") counts.thought++;
    else {
      const kind =
        event.type === "file_edit"
          ? "edit"
          : event.type === "tool_call"
            ? toolGroupAction(event)
            : event.type === "plan"
              ? "other"
              : undefined;
      if (!kind) continue;
      if (!order.includes(kind)) order.push(kind);
      if (event.type === "file_edit") edits.add(event.path);
      else counts[kind]++;
    }
  }
  counts.edit = Math.max(counts.edit, edits.size);
  const priority: Record<ToolAction, number> = { execute: 0, edit: 0, read: 1, other: 2 };
  const selected = [...order]
    .sort((a, b) => priority[a] - priority[b])
    .slice(0, 2)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const actions = selected.map((kind) => ({ kind, count: counts[kind] }));
  const remaining = order
    .filter((kind) => !selected.includes(kind))
    .reduce((sum, kind) => sum + counts[kind], 0);
  return {
    actions,
    remaining,
    thoughts: counts.thought,
    iconKind:
      order.length === 1 ? order[0] : order.length ? ("mixed" as const) : ("reasoning" as const),
  };
}

export function summarizeToolGroup(events: readonly StintEvent[], t: Catalog): string {
  return formatToolGroupSummary(toolGroupSummaryParts(events), t);
}

export function formatToolGroupSummary(
  { actions, remaining, thoughts }: ReturnType<typeof toolGroupSummaryParts>,
  t: Catalog,
): string {
  const labels = actions.map(({ kind, count }) => t.timeline[kind](count));
  if (labels.length) {
    const summary = labels
      .map((label, index) =>
        index && t.timeline.groupSeparator === ", "
          ? label.charAt(0).toLowerCase() + label.slice(1)
          : label,
      )
      .join(t.timeline.groupSeparator);
    return remaining
      ? `${summary}${t.timeline.groupOtherSeparator}${t.timeline.otherActions(remaining)}`
      : summary;
  }
  return t.timeline.groupThoughts(thoughts);
}

export function commandDisplayText(command: string): string {
  const text = command.trim();
  const match = /^(?:\S*\/)?(?:bash|zsh|sh)\s+-[a-z]*c\s+([\s\S]+)$/i.exec(text);
  if (!match) return text;
  const source = match[1];
  let quote = "";
  let value = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\" && quote !== "'") {
      const next = source[++i];
      if (next === undefined) return text;
      value += quote === '"' && !'"\\$`\n'.includes(next) ? `\\${next}` : next;
    } else if (quote && c === quote) quote = "";
    else if (!quote && (c === "'" || c === '"')) quote = c;
    else if (!quote && (/\s/.test(c) || /[|&;<>]/.test(c))) return text;
    else value += c;
  }
  return !quote && value.trim() ? value.trim() : text;
}

// Prefer the command or file location retained from the tool input.
export function liveWorkEntryLabel(
  entry: Extract<StintEvent, { type: "tool_call" | "file_edit" }>,
  worktreePath: string | undefined,
  t: Catalog,
): string {
  if (entry.type === "tool_call" && entry.command?.trim()) return commandDisplayText(entry.command);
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
      ? t.timeline.readFile(relative)
      : relative;
  }
  return entry.type === "tool_call"
    ? (entry.title && commandDisplayText(entry.title)) || t.timeline.liveAction
    : path || t.timeline.liveAction;
}
