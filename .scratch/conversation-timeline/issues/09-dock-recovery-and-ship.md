# 09 — Keep recovery and Ship decisions above the composer

Status: resolved
Blocked by: 07

## What to build

Let the developer recover a paused start or finish shipping without finding the original stint. Keep existing start, retry and Ship authority unchanged. [Stories 15–16 and 18](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [x] Show paused starts, preparation, sign-in and recovery with the reason and applicable continuation action. Preserve the chosen model, agent, permissions and existing recovery safeguards. Do not collect credentials or start work merely because a request appeared.
- [x] Show the reviewed commit and destination for Ship. Preserve explicit local merge, GitHub publication and pull request authorization, required checks and merge confirmation. Inspecting, switching or replaying a request never publishes or merges.
- [x] Exercise a failed start, retry and refresh alongside a second request, then local and GitHub Ship paths with fixtures. Verify scope, count, focus return, failure recovery and read-only outcomes without duplicate starts or writes. Only a recorded merge means Shipped.
- [x] Verify English and Simplified Chinese across requests, Needs you, confirmations, recovery errors, tooltips and accessible announcements. Preserve commands, external errors and project content verbatim.

## Comments

**2026-12-18 · Implement.** The conversation and Needs you share the same recovery and Ship requests. A failed start keeps its model, agent and permissions through retry. A preparation confirmation applies only to the start and attempt shown. Ship shows the reviewed commit and destination, checks the current pull request head and keeps publication and merge confirmations separate. Only a recorded merge leaves a read-only Shipped outcome.

- 687 focused web Vitest cases passed across 22 files. All 51 server cases passed outside the sandbox after a restart case timed out inside it. They covered start and sequence recovery, stale preparation confirmations and Ship safeguards. All 44 core work item and ticket cases passed after the status update, including repository parsing and dependency order.
- Chrome Playwright passed 140 cases across nine focused specs. Fixtures covered a second request and another work item, failed start, retry, refresh, keyboard focus return, local and GitHub shipping, stale checks, cancellation and duplicate writes. No real GitHub publication or merge took place. English and Simplified Chinese ran at 1440, 1024, 768 and 390 CSS px with dark mode at 1440 and 390. Reviewed desktop and narrow screenshots. Screenshots in `packages/web/coverage/e2e/ct09-final` and build output remain uncommitted.
- Core and web builds, workspace typecheck, lint (14 warnings and 8 infos), changed-file Biome formatting and `git diff --check` passed. The full suite was not run. Coordinator review and the ticket 10 distance check and maintainer walkthrough remain separate.
