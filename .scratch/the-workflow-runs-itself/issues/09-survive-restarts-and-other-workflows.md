# 09 — Survive restarts and other workflows

Status: resolved
Blocked by: 04, 06, 08

## What to build

Close the integration gaps left by 01–08. `index.ts` recovers stints and interrupted checks separately; close progress and the intent from 03 must also reconcile a ticket sequence and fix round without a window. `bundled-workflows.ts` defines Bug and Quick differently from Feature, `workflows.ts` permits custom stage IDs, and GitHub tracker freshness/identity can make a ticket or approval unsafe to act on. Exercise YAML semantics rather than workflow names. [Spec](../spec.md#testing-decisions)

## Acceptance criteria

- [x] With no window open, restart around authorization, launch, ticket handoff/checkpoint, selection of the next ticket, fix, checks and re-review. Reconcile each recorded intent once, retain outstanding decisions and never repeat an approval or checkpoint, silently resend an uncertain reply or launch a second stint. Uncertain process ownership and interrupted checks have an actionable recovery state.
- [x] Two windows, repeated approvals and a start failure racing approval cannot duplicate effects. Work items predating the feature and GitHub-discovered items stay inert until their first developer-started stint. Fresh GitHub tracker state participates in the sequence; stale, incomplete or ambiguous dependencies pause it safely.
- [x] Public-action fake ACP integration tests cover Bug, Quick and a custom workflow with different stage IDs, a stage without tickets and a no-skill Ship. YAML controls stage order, agent, skills and gate; no automatic push, PR, merge or permission escalation occurs. Cover only restart and cross-workflow cases not already proved in 01–08.
- [x] Browser specs reconnect two windows and inspect recovery at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-09 — Claude: Implemented by Codex in six slices and verified outside the sandbox.
- **Restart without a window.** The coverage inventory showed that tickets 01–08 already prove restart around approval intents (ready, starting, found and uncertain), a ticket stint before its unattended finish, a fix that was authorized or started, a finished fix before checks, restart during checks, and restart before the re-review. New tests cover the gaps:
  - A finished unattended ticket whose next selection never ran now reconciles on startup from durable facts: the `sequence_unattended_finish` event and the checkpoint HEAD. The selection records `sequence_selection_started` and its outcome, so a paused or tracker-unavailable sequence stays paused after the tracker is repaired and the app restarts, and Resume starts the next ticket once.
  - A fix whose re-review intent was not recorded runs checks and one re-review after restart.
  - The initial Review's fix intent was already durable before dispatch.
- **YAML, not names.** `brief.ts` chose instructions by built-in stage ids; it now uses stage properties. `workflow-yaml-flow.test.ts` runs Bug, Quick and a custom `triage → build → check → release` workflow with a ticketless stage, an evidence stage and a no-skill Ship. YAML decides order, agent, skill and gate, with no push, PR, merge or permission escalation.
- **GitHub.** Stale or unavailable ticket data could select a next ticket; a shared guard now pauses gate advancement and continuation. The post-stint GitHub refresh could also overwrite the tracker read used for selection; selection now awaits it and pauses without fresh data. `github-sequence-flow.test.ts` covers inert discovery across restart, unattended continuation, stale, incomplete and ambiguous dependencies, and Resume.
- **Browser.** `recovery.spec.ts` (12 cases) reconnects two windows after a server restart. It checks uncertain start with Retry, paused sequence with Resume (each exactly once across windows, keyboard-only), interrupted checks (the close card now explains them and keeps Run checks), a Review round in `checking`, and a resumed stint. I fixed the spec's divider locator and hid the empty conversation's manual start while the sequence is paused, matching the footer.
- **Checks.** Server and core:
  - 1,334 tests across the YAML, sequence, GitHub, next-stage, creation, Review, close-stage and core suites;
  - then 419 tests in the GitHub, sequence, workflow and next-start suites after the last server change.

  Web and static checks:
  - all 1,430 web unit tests pass;
  - 85 browser cases pass across `recovery`, `sequence-pause`, `ticket-sequence`, `review-round`, `next-start` and `create-and-start`;
  - typecheck, lint (14 baseline warnings) and format:check pass.

  The restart test that needs `/bin/ps` and the loopback tests pass outside the sandbox.

