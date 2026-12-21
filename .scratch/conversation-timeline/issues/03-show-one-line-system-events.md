# 03 — Show each system event on one line

Status: resolved
Blocked by: none

## What to build

Let the developer scan system facts and spot warnings without opening the details. Apply the same presentation to live events and recorded history. [Stories 8 and 19](../spec.md#messages-and-events)

## Acceptance criteria

- [x] Give each start and its cause, checkpoint, permission or memory decision, gate outcome, recovery and merge one collapsed line per fact. Do not repeat the same fact in separate banners and history rows.
- [x] Keep event type, result and any warning visible together. Keyboard expansion reveals available paths, errors, commits, failed checks and decision reasons. Contain wrapping or scrolling within the details.
- [x] On a language switch, render known past and live events, errors and accessible names in the selected language. For unknown legacy events, provide a localized explanation and disclose the original. Do not translate project content, commands or external output or rewrite history.
- [x] In a real browser at 360 CSS px in English and Simplified Chinese, exercise long paths and errors. Verify a single collapsed line, no clipped warnings, reachable details and no horizontal page overflow.

## Comments

**2026-12-17 · Implement.** Live and recorded system events share a one-line disclosure. A start includes its cause, permission decisions match their request and attempt, and recovery and checkpoint failures keep separate details. A recorded preparation failure leaves the retry available without repeating the error. Known system text follows the selected language. Unknown legacy events disclose the original record. No history was rewritten.

- Vitest passed 382 tests in 13 focused web files. The web build, `pnpm typecheck`, `pnpm lint` (14 warnings, 9 infos), Biome formatting and lint on the 24 changed web files (2 existing infos), and `git diff --check` passed.
- Chrome Playwright passed 182 focused cases covering system events, timeline, conversation, gates, settings, next starts, selected request dock cases, Ship, ticket sequence and Review fixes. All 40 system event, next start and timeline cases passed again on the final build.
- Intercepted project, WebSocket and history responses exercised an English to Simplified Chinese switch at 360, 390, 768, 1024 and 1440 CSS px, including dark mode at 390 and 1440. Enter and Space expanded and collapsed details with focus retained. Long paths and errors wrapped, the warning labels stayed visible on one line, and the page and conversation had no horizontal overflow.
- Reviewed screenshots in both languages at 360, 390 and 1440px, including expanded checkpoint errors at 360px. Screenshots remain outside the commit under `packages/web/coverage/e2e/ct03-{verify,last}`. Coordinator review, the ticket 10 distance check and the maintainer walkthrough remain separate. No full suite was run.
