// SPDX-License-Identifier: Apache-2.0
import { summarizeStint } from "@stintwork/core";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";

export function replyDockFixture(met: boolean) {
  const stage = met ? "spec" : "tickets";
  const stint = {
    ...recoveryStint("resumed"),
    stage,
    waiting: true,
    events: [
      {
        type: "message" as const,
        id: "last",
        text: "Here is the breakdown.\n\n**Does this look right?**",
      },
      { type: "conversation_state" as const, state: "waiting" as const },
    ],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = stage;
  const definition = snapshot.workflows.feature.stages.find((entry) => entry.id === stage);
  if (!definition) throw new Error(`Missing feature stage: ${stage}`);
  item.column = definition.column;
  item.tickets = [];
  item.stints = [summarizeStint(stint)];
  return { snapshot, stint };
}
