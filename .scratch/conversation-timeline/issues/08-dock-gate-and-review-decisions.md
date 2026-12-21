# 08 — Explain and resolve gate and Review blockers above the composer

Status: resolved
Blocked by: 06, 07

## What to build

Show why a gate cannot pass and what the developer can do before they try to approve. Keep the decision above the composer even when evidence or confirmation opens separately. [Stories 11 and 14–17](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [x] Cover gates with or without an open stint. Surface undecided memory proposals and unresolved handoff items from all relevant stints, including those discovered after checkpointing. A decision handled inside the gate card is not a second request.
- [x] Preserve whole-file restore warnings, explicit confirmations, change requests and approval authority. Exercise a retry after partial progress: do not repeat a completed handoff, checkpoint or decision. Folding history never advances the workflow.
- [x] Explain undecided findings, missing or unreadable reports and missing, running, failed or stale check evidence. Offer only applicable actions, including report recovery, finding decisions, sending findings back and rerunning checks. Refer to evidence without copying findings.
- [x] Keep the failed-check warning and reason requirement visible when an override is allowed. Exercise a second blocker and stale evidence to verify neither can be bypassed. Resolving one blocker updates the remaining conditions and leaves earlier outcomes read-only.
- [x] Test scrolling, switching requests, opening evidence, returning keyboard focus and refreshing mid-decision. Verify gate, Review and Needs you copy, dialogs, errors and accessibility text in English and Simplified Chinese.

## Comments

**2026-12-18 · Implement.** The selected gate previews its blockers above the composer before approval. The gate and Needs you count a covered decision once. Answered handoffs stay resolved and proposals from earlier stages stay available separately. Review decisions refer to findings by round, number and location. A missing report offers a new Review. A failed-check override requires fresh evidence, no other blocker and a reason. Changed evidence invalidates the confirmation.

- 743 focused Vitest cases passed across core and web. Another 122 server cases passed with file polling. Fake ACP and Git tests covered proposals discovered at checkpoint, an injected memory decision failure and a restart after an approval failure. Each retry left one handoff, one checkpoint and one record per decision.
- Chrome Playwright passed 244 cases across nine focused specs with intercepted project snapshots and live updates. The tests covered keyboard switching and focus return, scrolling, evidence and confirmation dialogs, refresh between decisions, missing reports, stale checks and a second blocker. English and Simplified Chinese ran at 1440, 1024, 768 and 390 CSS px, including dark mode at 1440 and 390. Reviewed desktop and narrow screenshots. Screenshots in `packages/web/coverage/e2e/ct08-delivery` and build output remain uncommitted.
- Four repository indexing and ticket parsing cases passed after the status update. Core and web builds, workspace typecheck, lint (14 warnings and 9 infos), changed-file Biome formatting and `git diff --check` passed. The full suite was not run. Coordinator review and the ticket 10 walkthrough remain separate.
