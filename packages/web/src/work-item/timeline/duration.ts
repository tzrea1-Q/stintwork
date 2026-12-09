// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code packages/shared/src/orchestrationTimingCopy.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { Catalog } from "../../i18n/en";

export function formatDuration(durationMs: number, t: Catalog): string {
  const { millisecond, second, minute, hour } = t.timeline;
  if (!Number.isFinite(durationMs) || durationMs < 0) return `0 ${millisecond}`;
  if (durationMs < 1_000) return `${Math.max(1, Math.round(durationMs))} ${millisecond}`;
  if (durationMs < 10_000) return `${Math.round(durationMs / 100) / 10} ${second}`;
  const totalSeconds = Math.round(durationMs / 1_000);
  if (totalSeconds < 60) return `${totalSeconds} ${second}`;
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (hours === 0) return `${minutes} ${minute} ${seconds} ${second}`;
  if (minutes > 0) return `${hours} ${hour} ${minutes} ${minute} ${seconds} ${second}`;
  return seconds > 0 ? `${hours} ${hour} ${seconds} ${second}` : `${hours} ${hour}`;
}
