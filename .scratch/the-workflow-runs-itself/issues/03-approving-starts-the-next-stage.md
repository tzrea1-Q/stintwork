# 03 — Approving starts the next stage

Status: ready-for-agent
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

- [ ] One approval names the next stage and agent and starts it without a brief preview; the brief and cause remain readable. A no-skill Ship displays reviewed commit and destination and performs no push, PR or merge. Existing and GitHub-discovered items remain inert until their first developer-started stint.
- [ ] Use the chosen stage agent. Model, effort and speed use that agent's latest stint in the work item, then project, then defaults; permission uses this work item's latest stint with any agent, else the project setting, including composer changes. Persist effective settings server-side. An unavailable model falls back to the agent default and says so; permission never rises automatically.
- [ ] Public-action fake ACP tests crash before/after intent, approval, launch and recording the start; repeat approval, race two windows and Retry against a failing start. Exactly one authorized stint results, approval stands on failure, and login/preparation or uncertainty has an actionable explanation. A stale approval never starts work.
- [ ] Browser specs cover label, brief, transition record, failure, login and Retry at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
