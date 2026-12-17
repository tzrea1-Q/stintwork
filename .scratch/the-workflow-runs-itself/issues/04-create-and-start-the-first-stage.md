# 04 — Create and start the first stage

Status: resolved
Blocked by: 03

## What to build

Join creation to the authorized start intent from 03. `create-work-item.ts` currently creates without starting, and the creation form and conversation start/brief controls are separate; use `workflows.ts` first-stage order rather than a Feature or Clarify special case. Preserve creation and expose the same retryable intent if starting fails. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] For each workflow, **Create and start &lt;first stage&gt;** names the chosen agent, creates the work item, opens its conversation and starts one first stint. A first stage without a skill presents its gate or actions without starting an agent.
- [x] A failed or login-blocked start leaves the created item intact with its reason and Retry; repeat submissions or restart do not create duplicate items or stints. Plain creation and existing entry points remain usable.
- [x] Fake ACP public-action tests cover creation, failure and retry; browser specs cover creation and resulting conversation at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-09 — Claude: Implemented by Codex in five slices and verified outside the sandbox.
- `POST /api/work-items` accepts `start: { agent, startId, model?, reasoning_effort?, speed? }`. Before the creation commit it writes a `close-pending` intent with cause `create`. The commit carries a `Stintwork-Create-Start: <startId>` trailer, and the intent is approved and dispatched in the background after that. Recovery starts a pending create intent only when that commit exists; otherwise it removes the intent.
- The first stage is the workflow's first stage in YAML order. If it has no skill, nothing is recorded and the response says `nextStart: null`, `firstStageSkill: null`. The close-stage request then offers that stage's gate.
- Sequential and concurrent repeats with the same `startId` return the existing item and intent, with no second item or stint. Failed and login-blocked starts keep the item and a failed intent, and ticket 03's Retry starts once. Existing and GitHub-discovered items stay inert across restart.
- Explicit model, effort and speed choices from the form override settings precedence for this first start only. They are validated against the agent's options, and the permission level still comes from the project.
- Interface: the primary action is "Create and start <first stage> with <agent>" ("创建并使用 <agent> 开始<阶段>"), with "Create" as the secondary action. A no-skill first stage offers only "Create". The new conversation opens at once. I hid the empty conversation's manual stage start while a start is pending, so it cannot race the intent.
- Checks: 1,261 server and core tests in the creation, next-start, GitHub, close-stage, finding, sequence and core suites, including the live-connection creation test. All 1,400 web unit tests pass. `create-and-start.spec.ts` (24 cases), `creation-details-brief.spec.ts` and `next-start.spec.ts` pass apart from the issue below. Typecheck, lint (14 baseline warnings) and format:check pass.
- Pre-existing issue, fixed separately: at 390 px, `next-start.spec.ts` intermittently reports the work item drawer overflowing by 40–150 px when a start-failure banner and the footer actions are shown together. The failure reproduces without this ticket's web changes.

