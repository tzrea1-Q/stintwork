# 01 — Open a work item as its conversation

Status: ready-for-agent
Blocked by: none

## What to build

From Pipeline, Overview or Jump to, open the same conversation in the main surface of the desktop or browser app. Use the existing stint history, brief preview and start action. [Spec, stories 1, 2 and 8](../spec.md#user-stories)

## Acceptance criteria

- [ ] Open a work item with stints in Clarify, Spec and twice in Implement. Read all segments oldest first, including both Implement stints. Each divider identifies the stage, agent and ticket when present. Each ended segment closes with its handoff and checkpoint or identifies missing evidence.
- [ ] Open a new Feature work item in Clarify. Preview its brief, use the stage’s default agent or choose an override, then start from the conversation. Reopen it while the agent is working and see the same stint continue exactly once.
- [ ] Use each entry point in the browser fixture. Verify that the developer can still reach review, checks and existing work item actions. Follow Variant D and the project’s source-attribution rules for any adapted files. [ADR 0025](../../../docs/adr/0025-the-work-item-conversation-is-the-primary-surface.md) · [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md)
- [ ] Check the empty, active and historical conversation at 1440, 1024, 768 and 390 px in English and Simplified Chinese. Apply the [frontend guide](../../../docs/agents/frontend.md) to the shared UI.
