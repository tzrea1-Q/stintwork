// SPDX-License-Identifier: Apache-2.0
import type { StartIntent } from "@stintwork/core";

export function nextStartPreventsManualStart(intent: StartIntent | null | undefined) {
  return !!intent && ["close-pending", "ready", "starting", "uncertain"].includes(intent.state);
}
