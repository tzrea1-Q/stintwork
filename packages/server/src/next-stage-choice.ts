// SPDX-License-Identifier: Apache-2.0
import {
  ticketsForSelection,
  selectNextTicket,
  stageAgent,
  type AgentProfile,
  type ProjectSnapshot,
  type TicketScope,
  type WorkflowDefinitions,
} from "@stintwork/core";
import { ticketsForDispatch } from "./ticket-merge.js";
import { trackerUnavailable } from "./sequence-status.js";
import { chosenModelAgent, type SettingsStint } from "./next-start-settings.js";

export function nextStageChoice(
  item: ProjectSnapshot["workItems"][number],
  workflows: WorkflowDefinitions,
  agents: readonly Pick<AgentProfile, "id">[],
  history: SettingsStint[] = [],
  warnings: ProjectSnapshot["warnings"] = [],
  scope?: TicketScope,
): NonNullable<ProjectSnapshot["workItems"][number]["nextStageStart"]> | null {
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex((candidate) => candidate.id === item.stage);
  const stage = position < 0 ? undefined : stages[position + 1];
  if (!stage) return null;
  if (!stage.skill) return { stage: stage.id, agent: null, willStart: false, reason: "no-skill" };
  if (stage.column === "implement" && trackerUnavailable(item, { warnings }, false))
    return { stage: stage.id, agent: null, willStart: false, reason: "tracker-unavailable" };
  if (stage.column === "implement" && item.tickets.length > 0) {
    const selection = selectNextTicket(
      scope?.kind === "ticket"
        ? ticketsForSelection(item, stage.id, workflows)
        : ticketsForDispatch(item, stage.id, workflows),
      scope,
    );
    if (selection.kind !== "ready")
      return { stage: stage.id, agent: null, willStart: false, reason: selection.kind };
    return {
      stage: stage.id,
      agent: chosenModelAgent(history) ?? stageAgent(item, stage.id, agents, workflows),
      willStart: true,
      ticket: selection.ticket,
    };
  }
  return {
    stage: stage.id,
    agent: chosenModelAgent(history) ?? stageAgent(item, stage.id, agents, workflows),
    willStart: true,
  };
}
