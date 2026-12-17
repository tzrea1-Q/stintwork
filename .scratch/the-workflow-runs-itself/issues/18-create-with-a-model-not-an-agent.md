# 18 — Create with a model, not an agent

Status: ready-for-agent
Blocked by: 13

## What to build

The composer already chooses a model from one list grouped by agent (conversation-surface ticket 42), but the creation form (`packages/web/src/CreateWorkItem.tsx`) still asks for an agent, and automatic starts use each stage's configured agent (ADR 0033). The maintainer has decided that the developer chooses only a model, and the model decides the agent. Record this in a new ADR that supersedes that part of ADR 0033, and update the M23 spec and GLOSSARY if a term changes.

## Acceptance criteria

- [ ] The creation form offers the same model picker as the composer, with the effort and permission controls beside it, and no agent choice. The primary action reads **Create and start &lt;stage&gt;** with the chosen model's name. The default is the project's last-used model, then the first stage's configured agent's default model.
- [ ] Every later start of the work item, automatic or manual, uses the work item's current choice from ticket 13. A stage's configured agent applies only when the work item has no choice yet. A choice whose agent is not prepared or not signed in stops with the existing Prepare and start or sign-in actions.
- [ ] Fake ACP public-action tests cover creation with a model from a second agent and the automatic start of the next stage with it. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
