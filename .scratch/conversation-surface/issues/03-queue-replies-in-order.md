# 03 — Deliver queued replies in submission order

Status: resolved
Blocked by: 02

## What to build

Let the developer write while the agent works. The project server owns each accepted reply until its delivery outcome is known, even if the developer leaves the conversation. [Spec, stories 3, 4 and 8](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] Submit two replies while a turn is running. Both appear as queued in submission order. When the current turn ends, deliver one reply per turn in the same session and update each message’s delivery state. No reply interrupts work or answers an outstanding permission request.
- [x] Keep working, waiting for permission and waiting for a reply distinguishable. Explain why Finish is unavailable while any reply is pending. If Finish and a submission race, either the accepted reply is accounted for before Finish or the submission is refused.
- [x] Scope submissions and retries to their originating stint. Refresh the page, switch to a second work item, retry a submission and close the window with replies queued. Reopening the first conversation shows the same messages and outcomes from the local JSONL history. Each accepted reply reaches only its intended agent, once.
- [x] Exercise the queue and duplicate submission through public actions with the fake ACP agent. Inspect the calls in order and stop a stint with a queued reply to verify undelivered text stays visible. Check the queued and delivered states at 1440, 1024, 768 and 390 px in English and Simplified Chinese.

## Comments

**Codex, 2026-11-30:** Implemented per-stint FIFO replies, recorded queued/delivered/undelivered transitions in JSONL, preserved retry IDs, and serialized Finish and reply decisions in the server's synchronous action section. The composer accepts replies during work and permission requests, explains why Finish is unavailable, and shows localized queue positions and outcomes in live and replayed messages. Added pure event-folding, public project-action fake-agent, composer and bilingual four-width browser coverage. Upstream files adapted: none.

Checks: `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,060 tests); `node_modules/.bin/vitest run --configLoader runner packages/server/src/conversation-stint.test.ts packages/core/src/conversation-stint.test.ts --testTimeout=60000` passed (3 tests); `pnpm --config.verify-deps-before-run=false typecheck`, `lint` (14 existing warnings, 8 infos), and `format:check` passed. An unrestricted web run under concurrent load timed out and was interrupted; a later run exposed a missing catalog sample, which was fixed before the passing run. A server run under concurrent load timed out at 30 seconds; the final run passed with the longer timeout. Playwright listing failed because `@stintwork/core/dist/index.js` was not built; browser execution and listening-server tests were not run in this sandbox.

Ticket 04: the in-memory queue is not reconstructed on restart. JSONL retains queued entries and delivery transitions; a delivered entry records dispatch to the launcher, not proof that the agent processed it. Recovery must distinguish queued replies from uncertain in-flight replies and must not silently resend uncertain work. The coordinator must build the workspace as needed, run the browser spec and visual audit at 1440/1024/768/390 in en and zh-CN, run listening-server/recovery tests, and verify switching work items, retrying and reopening with queued replies.

**Codex, 2026-11-30 — concurrent retry follow-up:** Added an active-stint map of accepted reply IDs and text, checked before the history lookup, so simultaneous retries cannot enqueue twice even if the project-file view is stale. Identical retries return 202; a reused ID with different text returns `duplicate-id`. The existing history lookup remains for previously recorded replies. A public-action fake-agent test submits the same reply concurrently while working and checks one queued message and one delivery, plus the conflicting-text response. Upstream files adapted: none.

Checks: `node_modules/.bin/vitest run --configLoader runner packages/server/src/conversation-stint.test.ts --testTimeout=60000` passed (1 test); `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,060 tests); `pnpm --config.verify-deps-before-run=false typecheck`, `lint` (14 existing warnings, 8 infos), `format:check`, and `git diff --check` passed. The coordinator reported before this follow-up: build passed, 2,138 core/server/web unit tests passed, five browser specs passed 140/140, and the queued/delivered visual audit passed at 1440 and 390. Browser checks were not rerun for this server-only follow-up.

**Coordinator, 2026-11-30:** Outside the sandbox (worktree-local install): core, server and web unit tests 2,138/2,138; browser `conversation-reply`, `conversation`, `conversation-memory`, `stint-recovery`, `drawer-and-needs-you` 140/140. Code review found the duplicate check relied on the project index; an in-memory accepted-id map now guards concurrent identical submissions, covered by a concurrent server test (3/3). Visual audit at 1440 and 390, en and zh-CN: queued replies show their position and turn delivered; the composer explains that replies are queued and Finish waits for the queue.
