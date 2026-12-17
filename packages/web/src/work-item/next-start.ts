// SPDX-License-Identifier: Apache-2.0
import type { ProjectSnapshot, StartIntent } from "@stintwork/core";

export function nextStartPreventsManualStart(
  intent: StartIntent | null | undefined,
  round?: ProjectSnapshot["workItems"][number]["reviewRound"],
) {
  return (
    (!!intent && ["close-pending", "ready", "starting", "uncertain"].includes(intent.state)) ||
    (!!round && ["fixing", "checking", "re-reviewing"].includes(round.phase))
  );
}
