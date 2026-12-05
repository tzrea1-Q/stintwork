# 40 — Withdraw or edit a queued message

Status: open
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

- [ ] Server tests cover withdraw, edit, keeping queue order, refusal after delivery, and recovery from the log.
- [ ] Unit and browser tests cover the queued list, Remove, Edit with Escape, and the already-sent case, in en and zh-CN.
