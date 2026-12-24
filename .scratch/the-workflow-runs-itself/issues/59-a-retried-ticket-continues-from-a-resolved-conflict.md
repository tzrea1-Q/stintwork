# 59 — A retried ticket continues from a resolved conflict

Status: resolved
Blocked by: none

## What to build

Reported as a major finding by the fifth review of `parallel-ticket-rounds`, at commit 8520988. The developer accepted it on the condition that it is fixed before the next packaged app.

Ticket 01 changes `shared.txt`, fails and keeps its checkpoint. Ticket 07 changes the same line and merges. Retrying 01 merges its old checkpoint into a new worktree and conflicts. The request returns 503 and the attempt is recorded as `preparation-failed`. If the developer resolves the conflict in that worktree and commits, the next retry returns 503 again: `packages/server/src/brief-preview.ts:443` skips attempts whose preparation failed and selects the first checkpoint, so each retry meets the same conflict in a new worktree. Ticket 01 and every ticket that depends on it cannot continue.

## Acceptance criteria

- [x] A retry whose start conflicts can continue. The conflict goes to the agent as the first work of the retry, the way ADR 0040 handles conflicts with main, or, if that does not fit, a result the developer resolved and committed in the retry's worktree is verified and used.
- [x] A resolved result is used only if it contains both the old checkpoint and the current work item branch, and the worktree is the one Stintwork created for that attempt.
- [x] Existing edits and checkpoints are never discarded, including after a restart in the middle.
- [x] The pause names the ticket and the conflicting files and says what to do, in both languages.
- [x] Server tests reproduce the case above end to end, and also cover a restart between the conflict and the retry.

## Comments

- 2026-12-24 Claude: The conflict is now the first work of the retry. Server tests cover the reported case, a retry the agent leaves unresolved, a conflict the developer resolves and commits, an attempt recorded as `preparation-failed` by an older version, a peer merging while a retry waits, and a restart between the conflict and the retry. The retry, merge, recovery and git tests pass outside the sandbox, as do the web and core unit tests.
