# 40 — Withdraw or edit a queued message

Status: resolved
Blocked by: none

## What to build

The developer reported this in the third M22 walkthrough on 2026-12-04. A message sent while the agent was working showed as queued, but it could not be withdrawn or edited before delivery. The reference lists queued runs above the composer, and each one can be edited or removed. See `QueuedRunsControl.tsx`, `useQueuedRunEdit.ts` and `queuedMessageEdit.ts` in the T3 Code checkout. Port that rendering under ADR 0026.

Changes:
1. **Queued list.** Queued messages show above the composer, in order, each with Edit and Remove.
2. **Remove.** Remove withdraws the message before delivery. The log records it as withdrawn, and the conversation shows it as withdrawn or drops it, following the reference.
3. **Edit.** Edit loads the text back into the composer. Sending replaces the queued message and keeps its place in the queue. Escape cancels the edit.
4. **Race with delivery.** If the message was delivered in the meantime, the server refuses the change with a clear code. The UI says the message was already sent and leaves the delivered text untouched.
5. A restart restores the queue and any withdrawals from the log.

## Acceptance criteria

- [x] Server tests cover withdraw, edit, keeping queue order, refusal after delivery, and recovery from the log.
- [x] Unit and browser tests cover the queued list, Remove, Edit with Escape, and the already-sent case, in en and zh-CN.

## Comments

### 2026-12-04 — Codex

Added durable queued-reply edits and withdrawals, replay and recovery, delivery-race refusal, and bilingual composer controls that preserve the existing draft. Adapted `apps/web/src/components/chat/QueuedRunsControl.tsx`, `useQueuedRunEdit.ts` and `queuedMessageEdit.ts` for the queue UI and edit flow. Added core, server, recovery and web unit tests, plus `queued-replies.spec.ts` for both languages, light and dark, and responsive widths. Browser verification is pending outside the sandbox.

Checked the affected core, server and web unit tests, including a resumed server queue, plus `pnpm typecheck`, `pnpm lint` (14 existing warnings) and `pnpm format:check`. The browser spec was not run in the sandbox.

### 2026-12-04 — Codex (visual follow-up)

Moved the queue above the composer surface and adapted the dashed bubbles and hover/focus actions from `apps/web/src/components/chat/QueuedRunsControl.tsx`. The coordinator reported the earlier browser specs passed; the updated visual spec needs an outside-sandbox run.

### 2026-12-04 — Codex (timeline follow-up)

Hide queued and withdrawn replies in the conversation stream; queued replies remain in the composer queue and delivered replies enter the timeline. Added stream coverage and updated timeline and conversation browser specs. Browser execution remains outside the sandbox.

Affected stream and conversation unit tests passed. The updated timeline, conversation-header, conversation-reply and conversation-recovery-replies browser specs need an outside-sandbox run.

The affected stream and conversation unit tests passed; typecheck, lint and format:check passed. The browser specifications require the coordinator's outside-sandbox run.
