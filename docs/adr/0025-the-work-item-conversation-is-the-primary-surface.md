<!-- SPDX-License-Identifier: Apache-2.0 -->
# The work item conversation is the primary surface

Status: accepted 2026-11-28 by the maintainer

In v0.3 the developer schedules each stint and advances each stage by hand. The maintainer found that completing a requirement takes dozens of clicks. The workflow should run itself while the developer decides at gates.

## Decision

Opening a work item shows its conversation: all its stints in order, with messages, tool calls, plans, permission requests, stage dividers naming the agent and stage or ticket, and gate cards. The composer messages the running agent and can override the stage's default agent.

A deterministic server orchestrator follows the workflow YAML. When a stint ends with its handoff and stage output, it shows a gate card. Approval records the approval in `workflow.yaml` as today and starts the next stage's stint with its default agent. Text sent at a gate goes to that stage's agent as a change request. Implement runs tickets in blocking order, one stint at a time, each ending with a checkpoint. Review findings go back to a fix stint. Every stage keeps a developer gate; a workflow file may later mark a gate automatic.

The layout follows T3 Code's structure: a sidebar groups work items by stage and shows Needs you as badges; the conversation and composer occupy the main surface; a right panel holds the spec, tickets and diff. Pipeline stays as an overview view.

The conversation adds no top-level concept. It is the work item's stints shown in order. Durable state remains in repo files under ADR 0001, and conversation history remains JSONL stint logs in `.stintwork/local/`; there is no SQLite for now.

## Consequences

This supersedes brief §3's primary Pipeline view, §10's screen model and the click-to-advance stage flow. [ADR 0006](0006-views-are-separate-from-project-state.md) still holds. It partly supersedes [ADR 0020](0020-work-surfaces-drop-page-titles-and-detail-can-go-full-screen.md): the conversation replaces the docked detail panel.
