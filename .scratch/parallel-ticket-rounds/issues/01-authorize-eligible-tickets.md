# 01 — Preview and authorize the eligible tickets

Status: resolved
Blocked by: none

## What to build

Let the developer see exactly which local Markdown tickets can start when approving Tickets or continuing Implement. Keep the existing choices for all tickets, one ticket round or one eligible ticket.

[Spec](../spec.md#what-can-start) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Use the work item worktree for eligibility. Require an unresolved `ready-for-agent` ticket with all blockers resolved. Recheck on each start and skip deferred work while independent tickets qualify.
- [x] Show the eligible numbers before authorization. Record the full round in ascending number order even if it exceeds five. Rechecking eligibility can withhold a member but cannot add another. An exhausted round needs fresh authorization.
- [x] Allow any eligible single ticket, including one other than the lowest number. Reject a stale or blocked choice without substituting another. Show the recorded scope, remaining work and why starts have paused.
- [x] Exercise both entry points with six eligible tickets and a seventh blocked by 01. Show which tickets each scope allows as statuses change. Cover missing blockers, cycles, unreadable tracker data and the available next action. Keep GitHub Issues sequential.

## Comments

**2026-12-21 · Codex**

Tickets approval and Implement continuation now preview the eligible numbers from the work item worktree. Both accept any eligible single ticket and check the round shown to the developer against the current tickets. Starts recheck eligibility after setup. The conversation shows the recorded scope, unresolved tickets and the reason for a pause.

- Real Git worktrees and a fake agent exercised both entry points. All tickets ran 01–07, a round stopped after 01–06 until fresh authorization, and selecting 06 started only 06. The main checkout kept 06 deferred. Blocked, stale and unreadable requests started no agent. This verifies authorization with the existing sequential runner. Ticket 04 covers concurrent dispatch.
- Focused Vitest runs passed 342 core and web tests and 83 server tests, including sequential GitHub Issues and restart coverage. After the final request handling changes, all 25 authorization, sequence flow and interaction tests passed again. The restart tests needed native process inspection outside the sandbox.
- Core and web builds passed. All 25 Playwright cases in `approval-scope`, `sequence-pause` and `sequence-start-failed` passed in Chrome. The scope and pause suites covered English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px with both themes at 1440 and 390. Inspected screenshots at 1440 and 390 in both languages. Screenshots remain in `packages/web/coverage/e2e/test-results/`. Coordinator review is separate.
- Typecheck, lint, formatting of the 24 changed source and test files, and `git diff --check` passed. Lint reported 16 warnings and 7 informational diagnostics. Used the main checkout’s matching Biome 2.5.15 binary because the local native package was missing. Build output and browser artifacts remain ignored.
