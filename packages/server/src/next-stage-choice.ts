// SPDX-License-Identifier: Apache-2.0
import {
  stageAgent,
  type AgentProfile,
  type ProjectSnapshot,
  type WorkflowDefinitions,
} from "@stintwork/core";

export function nextStageChoice(
  item: ProjectSnapshot["workItems"][number],
  workflows: WorkflowDefinitions,
  agents: readonly Pick<AgentProfile, "id">[],
) {
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex((candidate) => candidate.id === item.stage);
  const stage = position < 0 ? undefined : stages[position + 1];
  if (!stage) return null;
  const reason = !stage.skill
    ? "no-skill"
    : stage.column === "implement" && item.tickets.length > 0
      ? "ticket-sequencing-pending"
      : undefined;
  return {
    stage: stage.id,
    agent: reason ? null : stageAgent(item, stage.id, agents, workflows),
    willStart: !reason,
    ...(reason ? { reason } : {}),
  };
}
