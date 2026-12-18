# 05 — Follow each Review round on one card

Status: resolved
Blocked by: 01, 02

## What to build

Within a Review visit, let the developer trace each finding from the reviewed commit through the work that followed. Group by recorded links, not adjacent stints or matching commits. [Stories 9–11](../spec.md#review-rounds-and-checks)

## Acceptance criteria

- [x] One card follows the initial review, linked automatic fix, checkpoint, check progress and re-review. Show the reviewed commit, progress, any unresolved fix or failed re-review and its reason. Keep each stint's exchanges and originals accessible inside the round.
- [x] A developer-requested fix starts a new card referring to the original findings, with its own linked checks and re-review. An independent review starts another card even on the same commit. Keep older unlinked stints readable without inventing a relationship.
- [x] Show each finding once with severity, location, explanation and recorded decision. Use counts or references elsewhere and preserve distinct findings with identical wording. Only the applicable latest review supplies current findings; a fix is not a verdict.
- [x] Distinguish a valid empty report (zero) from a missing or unreadable report (unknown, with failure and available original). Never fall back to an older clean verdict.
- [x] Test live and reopened history in English and Simplified Chinese, including a failed re-review followed by an independent review. Verify two distinct cards, accessible progress and failure text, and no duplicated reports or findings.

## Comments

**2026-12-18 · Implement.** Stint summaries retain the recorded cause. Each Review visit groups automatic fixes and re-reviews by their source stint IDs. Developer-requested fixes link back to numbered findings, and independent reviews and unlinked history stay separate. Only the latest applicable review in the current visit supplies current findings. Missing or unreadable reports show an unknown result and preserve available replies. Check progress follows the fix, with unverified results marked unavailable. Historical check details and overrides belong to ticket 06.

- Vitest passed 118 tests in core stints and server Review round and gate suites. Nine web suites passed 315 tests, then Conversation passed all 39 after adding one check-progress case, for 434 distinct tests overall. No full suite was run.
- Chrome Playwright passed 48 cases across Review rounds, developer send-back, report repair and finished-turn originals. The browser fixtures used intercepted snapshots, WebSocket updates and HTTP history. A failed re-review and a subsequent independent review on the same commit stayed on two cards after reload. A later missing report left the earlier zero result historical. Keyboard checks covered finding links and both original replies. The repair test now focuses the disclosure by role after targeting the inner text failed.
- Layout checks covered English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px, with both colour schemes at 1440 and 390. Inspected screenshots at 1440 and 390 in both languages. Screenshots remain outside the commit under `packages/web/coverage/e2e/ct05-final`. Coordinator browser review and the ticket 10 walkthrough remain separate.
- Core and web builds, workspace and web typechecks, lint (14 warnings and 9 infos), Biome formatting checks and `git diff --check` passed.
