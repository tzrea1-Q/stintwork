# 31 — Prepare an agent from a paused ticket sequence

Status: done
Blocked by: none

## What to build

In the maintainer's walkthrough (2026-12-17, `conversation-timeline`, ticket 03), quitting the app interrupted the running ticket stint. After the relaunch every agent is `not-prepared` until the person confirms its source. The sequence's automatic start of ticket 03 failed with `agent-not-prepared`, and the sequence paused with `reason: "start-failed"`.

That left no way forward in the app:

- `RequestArea` hides `NextStartBanner`, the only banner with the "review the agent source and prepare" flow (`PreparationDetails` and the confirm retry), whenever the sequence is paused.
- `SequenceBanner` shows "Ticket 03 couldn't start. This agent needs preparation first." Its button posts `/sequence/resume`, which forwards to `/next-start/retry` with an empty body. While `lastFailure` is `agent-not-prepared`, that route answers 409 `agent-not-prepared` with the preparation details unless the body confirms them, so the resume always fails and the banner only shows that resuming failed.

The maintainer was unblocked by posting the two retry requests by hand.

## Acceptance criteria

- [x] When the sequence is paused because a start failed (`reason: "start-failed"`), the conversation offers the same recovery as a failed next start: for `agent-not-prepared`, the preparation details and a confirm action that starts the ticket. For `login-required`, it offers the login command, and for other failures a retry. A single banner says which ticket could not start; the paused-sequence banner and the next-start banner do not both appear.
- [x] Confirming starts the ticket and the sequence goes back to running, with no page reload.
- [x] A browser spec covers a paused sequence whose start failed with `agent-not-prepared`: it shows the preparation details, confirms, and sees the ticket start; it fails without the fix.
- [x] Find out whether an app relaunch should require confirming an agent again when the installed executable and the pinned adapter are unchanged. It should not (see the Codex comment below); remembering the confirmation moved to ticket 32.

## Comments

Codex: 2026-12-17 — Confirmation does not survive a server relaunch: `packages/server/src/stints.ts` keeps `confirmedSources` in memory, and `packages/agents/src/availability.ts` starts with `not-prepared` without previous availability. The retry route selects preparation again; `packages/server/src/brief-preview.ts` prepares briefs, not persistent source consent. `packages/agents/src/adapter-cache.ts` reuses verified cache entries and only asks its preparation callback on a cold cache, but the retry route still requires an explicit confirmation after `agent-not-prepared`. ADR 0011 requires explicit first use and reusable verified cache, not confirmation after each relaunch; ADR 0036 says authorized starts wait for needed preparation. Recommend a follow-up to persist and safely revalidate the confirmed source identity and pinned adapter before reusing consent; retain confirmation when either changes. No relaunch behavior changed here.
- 2026-12-17 — Claude: `e2e/sequence-start-failed.spec.ts` passes with the fix and times out without it (the confirm button is missing). Web unit tests pass. Remembering a confirmed source across relaunches is ticket 32.
