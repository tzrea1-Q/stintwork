// SPDX-License-Identifier: Apache-2.0
import type { Stint, StintSummary } from "./stints.js";

export type DeveloperNote = { id: string; at: string; text: string; source?: "review" };

export function hasUnresolvedHandoff(unresolved: string): boolean {
  const text = unresolved
    .trim()
    .replace(/^[-*+]\s+/, "")
    .replace(/[*_`]/g, "")
    .trim();
  return (
    text.length > 0 &&
    !/^(?:none|n\/a|无|产品问题均已澄清，Clarify 阶段仍待开发者批准)[.!。]?$/i.test(text)
  );
}

export function stageUnresolvedHandoff(
  item: { stints: readonly StintSummary[] },
  stageId: string,
): string | undefined {
  const latest = item.stints
    .filter((stint) => stint.stage === stageId && stint.endedAt !== null)
    .reduce<StintSummary | undefined>(
      (a, b) => (!a || (b.endedAt ?? "") > (a.endedAt ?? "") ? b : a),
      undefined,
    );
  const unresolved = latest?.handoff?.unresolved;
  return unresolved && hasUnresolvedHandoff(unresolved) ? unresolved : undefined;
}

export function pendingDeveloperNotes(
  stints: readonly Stint[],
  reviewNotes: readonly DeveloperNote[] = [],
): DeveloperNote[] {
  const consumed = new Set(
    stints.flatMap((stint) =>
      stint.status === "preparation-failed"
        ? []
        : (stint.brief.developerNotes?.map((note) => note.id) ?? []),
    ),
  );
  return [
    ...reviewNotes.filter((note) => !consumed.has(note.id)),
    ...stints.flatMap((stint) =>
      stint.handoffAnswer?.note && !consumed.has(stint.id)
        ? [{ id: stint.id, at: stint.handoffAnswer.at, text: stint.handoffAnswer.note }]
        : [],
    ),
  ].sort((first, second) => first.at.localeCompare(second.at) || first.id.localeCompare(second.id));
}
