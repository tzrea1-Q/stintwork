# 04 — Create and start the first stage

Status: ready-for-agent
Blocked by: 03

## What to build

Join creation to the authorized start intent from 03. `create-work-item.ts` currently creates without starting, and the creation form and conversation start/brief controls are separate; use `workflows.ts` first-stage order rather than a Feature or Clarify special case. Preserve creation and expose the same retryable intent if starting fails. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] For each workflow, **Create and start &lt;first stage&gt;** names the chosen agent, creates the work item, opens its conversation and starts one first stint. A first stage without a skill presents its gate or actions without starting an agent.
- [ ] A failed or login-blocked start leaves the created item intact with its reason and Retry; repeat submissions or restart do not create duplicate items or stints. Plain creation and existing entry points remain usable.
- [ ] Fake ACP public-action tests cover creation, failure and retry; browser specs cover creation and resulting conversation at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
