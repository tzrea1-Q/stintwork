# 04 — Make the latest checks readable

Status: resolved
Blocked by: none

## What to build

Show which checks count toward the current work item's gate and let the developer investigate a failure without reading every log. [Stories 12–13](../spec.md#review-rounds-and-checks)

## Acceptance criteria

- [x] Distinguish no checks configured, not yet run, pending, running, cancelled, passed and failed. Show each latest check's name, status, duration, commit and freshness where known, using the existing evidence rules.
- [x] Give a failure a short, bounded, readable excerpt when available. Reveal the command and available full output on demand. Clearly identify partial or unavailable output; never present an excerpt as the full log.
- [x] Exercise live progress, cancellation, failure, a changed head and refresh. A stale pass is not a current pass. A rerun updates the latest view without pairing the new result with the earlier output.
- [x] Verify English and Simplified Chinese statuses, errors and keyboard-accessible disclosures with long output. Preserve check names, commands and external output verbatim.

## Comments

**2026-12-17 · Implement.** The conversation and Review share the latest checks. Only fresh passes matching both the configured name and command count toward the total. Failure excerpts show up to four lines and 320 characters. Opening a check reads output for its execution ID. An ambiguous legacy lookup returns no output, and logs without a recorded length show that completeness is unknown. No history was rewritten.

- Vitest passed 482 focused tests across 13 files. Core checks and Review evidence passed 73, the server Review gate passed 65, and nine web files passed 332. The sandbox denied the WebSocket test a loopback listener. All 12 server checks tests passed on rerun outside the sandbox, including a real failure and pass on the same commit with different output verified after a server restart.
- Chrome Playwright passed 64 focused cases covering Review blockers, Review rounds, check updates and the Review dialog. Intercepted snapshots, WebSocket messages and output responses exercised live progress, cancellation, a rerun, a changed head, reload, unavailable logs and long output. Enter and Space operated the disclosure and the log scrolled independently by keyboard.
- Layout checks covered English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px, both colour schemes at 1440 and 390, and the Review dialog at 360. Reviewed screenshots at 360, 390 and 1440 in both languages. Screenshots remain outside the commit under `packages/web/coverage/e2e/ct04-final`.
- The web build, workspace and web typechecks, lint (14 warnings, 9 infos), Biome formatting check and `git diff --check` passed. No full suite was run. Coordinator review and the ticket 10 walkthrough remain separate.
