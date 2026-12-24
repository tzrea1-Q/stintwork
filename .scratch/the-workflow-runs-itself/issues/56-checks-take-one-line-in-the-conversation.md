# 56 — Checks take one line in the conversation

Status: resolved
Blocked by: none

## What to build

The conversation always ends with the full "Latest checks" list (`packages/web/src/work-item/Conversation.tsx`). With 5 failed checks it is 728 px high in a 900 px window, where the visible conversation is about 510 px. While an agent works, its live output is above this list, out of sight. A fix also shows its own checks in its review round, so the same results appear twice.

Checks belong to a point in the conversation. They must not push away what is happening now.

ADR 0038 asks for the name, status, duration, commit and freshness of the latest checks, and a short excerpt for a failure. Keep all of it, one click away.

## Acceptance criteria

- [x] The latest checks are one line, for example "Checks · 5 of 5 passed · 2297bb5 · 27 min", with the same disclosure as other system events. It opens in place to the full list.
- [x] The line stands where the checks ran in the conversation. Later stints and their output come after it.
- [x] While an agent works, its live output is the last thing in the conversation, and following the output keeps it visible.
- [x] While checks run, the line shows which check is running and how many are done.
- [x] When checks fail, the line names them. The opened list puts failed checks first with their excerpts, and passed checks take one row each.
- [x] Checks shown in a review round are not repeated at the end of the conversation.
- [x] Checks that no longer apply to the current commit say so in the line.
- [x] The Review overlay and work item details keep the full list.
- [x] Unit tests, and a browser spec in both languages at 1440 and 390 px that measures the live output staying in view during a stint after finished checks.

## Comments

- Focused web unit tests: 50 passed with at most 3 Vitest workers. Lint passed with warnings. The new browser spec is discoverable in both languages at 1440 and 390 px, but was not run and produced no screenshots because browser execution is unavailable in this environment. Browser verification and coordinator visual review remain pending.
- 2026-12-24 Claude: Browser specs pass: checks-line, review-gate-blockers, conversation-walkthrough, and review-round. I reviewed the screenshots in Chinese at 1440 and 390 px. Unit tests for web and core (2777), typecheck, lint, format and licence checks pass. When the work item moves to the next stage, the row stands in the new stage and starts closed. Two fixtures outdated since parallel ticket rounds are corrected in the same change: `board.spec.ts` cloned a running stint into other work items, and `recovery.spec.ts` resumed a sequence without tickets.
