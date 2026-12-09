# 41 — Recover a stint when startup inspection is slow

Status: resolved
Blocked by: none

## What to build

On 2026-12-06 the developer reopened the rebuilt app (40e51d0) to finish work item `adr-numbers-collide-across-branches`, stuck since the third M22 walkthrough. Recovery was blocked with "Writer inspection remained uncertain", so the stint stayed `running` and approval stayed unavailable with `agent-working`. No writer was alive. Nothing retries a blocked recovery until the app restarts.

In `stopStintProcesses` (`packages/agents/src/process-ownership.ts`), the startup scan runs up to 4 times, 500 ms apart, within 3 seconds. Any short-lived process of the same user that starts during a scan makes that scan uncertain, and only the fourth scan may dismiss processes that did not persist. If the time runs out after the second or third scan, recovery is blocked although no process was unreadable in every scan. Replaying the check later against the same recorded attempt cleared 16 of 16 times, but several runs took 2.5–2.8 seconds. In an isolated copy, recovery then ended the stint with its checkpoint, and approval reached Spec.

Changes:
1. **Budget.** Give the startup scan enough time for all its scans on a busy machine. A live writer, or a process unreadable in every scan, still blocks.
2. **Retry without a restart.** While recovery is blocked, the close card says why and offers Retry. Retry runs the same ownership check again and, if it passes, continues recovery normally. It never skips the check, and a second click during a retry does nothing. The warning goes away once recovery succeeds.

## Acceptance criteria

- [x] Agent tests cover slow scans with changing short-lived processes (recovers), a live writer (blocks) and a persistently unreadable process (blocks).
- [x] Server tests cover a blocked recovery that recovers on retry, one that stays blocked, and concurrent retries.
- [x] Unit and browser tests cover the close card's reason and Retry, in en and zh-CN.

## Comments

### 2026-12-06 — Codex

Expanded the startup inspection budget to allow four complete scans on a busy machine without weakening ownership checks. A cleanup-blocked recovery now exposes the existing close card and reason; Retry repeats inspection, resumes recovery once, and removes the warning after inspection succeeds. Concurrent closes, shutdown during retry, and unrelated recovery blocks remain safe. Updated the bilingual card and browser coverage for a blocked startup with no finishing turn.

Checked the affected ownership, close-stage, card and request-area unit tests, targeted recovery retry and conflict tests, `pnpm typecheck`, `pnpm lint` (14 existing warnings), and `pnpm format:check`. The updated `packages/web/e2e/close-stage-cleanup.spec.ts` requires an outside-sandbox browser run.

### 2026-12-06 — Codex (review fixes)

Separated startup recovery retry from stage close and approval, including when close progress already exists or gate requirements are unmet. Restored deferred startup inspection and fail-closed recovery log errors. The card now presents startup inspection separately from a failed handoff, and the original post-handoff cleanup retry remains unchanged. Added phase, saved-progress, blocked, concurrent, shutdown, conflict, log-failure, route guard, and bilingual card coverage. Updated the browser spec with separate startup and post-handoff cases; browser execution remains for outside the sandbox.

Checked the affected ownership, close-stage, card and request-area unit tests; the targeted recovery and GitHub identity tests; `pnpm typecheck`, `pnpm lint` (14 existing warnings), and `pnpm format:check`.

### 2026-12-06 — Codex (browser follow-up)

Refresh the close preview when relevant work-item lifecycle or request values change, preserve decisions and confirmations, and discard stale responses. A blocked startup recovery now has its own bilingual message, collapsed diagnostic details and retry action; the composer hides finishing and stop controls while blocked. An obsolete `finish-in-progress` handoff error no longer prevents the ready-to-approve presentation. Added focused web and snapshot tests, and extended `close-stage-cleanup.spec.ts` through blocked, recovering and ready states at all required widths in both languages and themes. The browser spec remains unrun in the sandbox.

Checked the affected web tests and targeted server recovery tests, `pnpm typecheck`, `pnpm lint` (14 existing warnings), and `pnpm format:check`.

### 2026-12-06 — Codex (approval progress follow-up)

Restored one-second progress polling during close requests while keeping snapshot-triggered refreshes deferred until the request ends. Snapshot refresh keys are recorded only after their responses apply, so aborted reloads and React StrictMode's initial effect are retried. Late poll responses cannot replace a completed close result. Added focused web tests for the poll, aborted reload and StrictMode; checked the affected web tests, typecheck, lint and format.
