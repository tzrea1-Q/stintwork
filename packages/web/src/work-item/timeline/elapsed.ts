// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/AgentElapsed.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { Catalog } from "../../i18n/en";

export function formatElapsed(durationMs: number, t: Catalog): string {
  const seconds = Math.max(0, Math.floor(durationMs / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return t.timeline.elapsedSeconds(seconds);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return t.timeline.elapsedMinutes(minutes, String(seconds % 60).padStart(2, "0"));
  return t.timeline.elapsedHours(hours, String(minutes % 60).padStart(2, "0"));
}
