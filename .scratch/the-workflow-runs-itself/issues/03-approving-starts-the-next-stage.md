# 03 — Approving starts the next stage

Status: resolved
Blocked by: 01, 02

## What to build

Add the deterministic server orchestrator to the existing close-stage action and project-server recovery. `close-stage-progress.ts` atomically records handoff, checkpoint, memory and approval, but `stints.ts` discards stale progress when the stage changes; today approval and `POST /api/stints` are separate. `index.ts` recovers existing stint logs and process ownership, not authorization for a new start. Persist the intent before its effect and reconcile with both mechanisms; do not infer authorization from a discovered work item. `stage-agent.ts`, `stint-settings.ts` and `useModelPreferences.ts` expose the settings split: browser-local recent models cannot drive an unattended start. Reuse the banner and divider, not a new surface. [Spec](../spec.md#implementation-decisions)

Until 05 adds ticket selection, entering an implementation stage with tickets retains the existing manual ticket start; it must not start an unticketed stint or claim sequencing is active.

| Intent state | Event and transition |
|---|---|
| Authorized / close pending | Approval request records cause, work item, target stage, chosen agent, settings and stable start identity; complete or resume the existing close steps. An unapproved or stale gate never starts work. |
| Ready to start | Approval is durably current; dispatch only the recorded start. A no-skill stage enters its gate/actions without an agent. |
| Starting | Reserve the identity before launch. Reconcile any existing log, process ownership or uncertain delivery before another attempt; no duplicate process. |
| Started | Bind the actual stint to the intent and record why it started in the conversation; the stint's own recovery owns its subsequent work. |
| Blocked / failed | Preserve approval and intent; show reason and setup/login or Retry. Retry uses the same intent and creates a new attempt only after the previous one is proved inactive; never repeat completed close steps. |
| Uncertain | Pause when ownership or delivery cannot be proved; expose recovery, never guess or silently resend. Reconciliation after restart resumes only recorded authorization. |

## Acceptance criteria

- [x] One approval names the next stage and agent and starts it without a brief preview; the brief and cause remain readable. A no-skill Ship displays reviewed commit and destination and performs no push, PR or merge. Existing and GitHub-discovered items remain inert until their first developer-started stint.
- [x] Use the chosen stage agent. Model, effort and speed use that agent's latest stint in the work item, then project, then defaults; permission uses this work item's latest stint with any agent, else the project setting, including composer changes. Persist effective settings server-side. An unavailable model falls back to the agent default and says so; permission never rises automatically.
- [x] Public-action fake ACP tests crash before/after intent, approval, launch and recording the start; repeat approval, race two windows and Retry against a failing start. Exactly one authorized stint results, approval stands on failure, and login/preparation or uncertainty has an actionable explanation. A stale approval never starts work.
- [x] Browser specs cover label, brief, transition record, failure, login and Retry at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-08: Started the server work with a tested intent transition function and atomic local storage. Approval/start integration, settings resolution, recovery, endpoints and public-action coverage remain to be implemented; this ticket is not complete.
- 2026-12-08: Added uncertain-intent reconciliation transitions, server-side settings selection, shared start path, automatic next-stage start after approval, cause logging, and intent snapshot/GET exposure. Fake ACP coverage includes settings, concurrent close, login, Ship and ticketed Implement; close-stage tests pass. Restart intent recovery and Retry remain for the next slice. Three existing HTTP tests require a TCP listener; eight selected-launch cases also fail against an archived HEAD in this sandbox.
- 2026-12-08: Approval now reserves and dispatches the next stint in the background. Added manual-start supersession, cause-bound stale checks, startup reconciliation and Retry with attempt ownership/marker checks. Server tests cover delayed readiness, duplicate/retry races, manual continuation, restart with and without logs, live markers, stale/reopened gates, Ship and inert existing items. Banner UI remains for the next round.
- 2026-12-08: Added the shared next-stage preview choice, agent-labelled approval, start and failure banners with Retry and copyable login command, and approval/model-fallback text in the stint divider. Added unit coverage and a 12-case bilingual/responsive Playwright matrix with per-state screenshots. Browser execution and screenshot review remain pending: this sandbox rejects the fixture server's TCP listener with EPERM.
- 2026-12-08: Web units pass (1,371 tests); the close-stage and next-start server suites pass (43 tests). Typecheck, lint and format checks were run. Playwright lists all 12 requested width/language/theme cases, but the run stops before browser launch with `listen EPERM` on 127.0.0.1:4178. No screenshots or coordinator visual review were produced in this sandbox.

2026-12-08 — Claude: Verified outside the sandbox.
- Server: `stints.test.ts`, close-stage, next-start (transitions, settings, flow, restart recovery, Retry), core, the agent conversation and stint-history suites pass, 1,341 tests.
- Browser: `next-start`, `close-stage`, `review-close-stage` and `conversation-start` pass, 112 tests. `next-start.spec.ts` covers approve-with-start, starting, each failure, Retry and the divider at four widths, two languages and both schemes.
- I reviewed the zh-CN screenshots at 1440 light and 390 dark. The button names the stage and agent. Starting is a quiet row. Needs-login shows a copyable `codex login`. Approval-stale has no Retry. The divider says why the stint started and names a model fallback.
- Typecheck, lint (14 warnings) and format pass.
- Not yet tried: an approval that starts a real agent. Ticket 10's walkthrough covers it.


2026-12-09 — Claude: Follow-up after a full browser-suite run.
- The footer no longer offers a manual stage start while a next-start intent is `close-pending`, `ready`, `starting` or `uncertain`. A shared helper keeps it consistent with the empty conversation. The height-capped footer now scrolls.
- `next-start.spec.ts` failed intermittently at 390–1440 px because `assertLayout` measured the drawer while Motion's `layout="position"` transform was still moving the footer. `assertLayout` now re-measures for up to two seconds until the layout settles; a real overflow still fails. A zh-CN 390 px login-required case was added.
- Two specs had drifted from earlier tickets. `creation-details-brief` now selects "Create" exactly, since ticket 04 added "Create and start…". In the Needs-you fixture, the handoff item moved off a2: since ticket 01, a2's ticket stints belong in its close-stage card, which also adds one queue item.
- Full browser suite before these fixes: 1,193 passed, 18 failed. After them, the affected specs pass, and `appearance` and `motion-board` pass on rerun.
