# 10 — Remove only safely merged ticket worktrees and branches

Status: resolved
Blocked by: 02

## What to build

After a verified merge, remove temporary ticket resources when safe. Tell the developer what remains and why so they can recover their work.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Prove Stintwork created the ticket worktree and branch, the intended result was verified, no files need preserving and no commits remain unmerged. Recheck before removing anything. Leave the work item and main checkouts intact.
- [x] Keep resources with uncertain ownership, outstanding edits, files to preserve or commits ahead of the merge. Identify the retained path or branch and reason in the conversation. Preserve stint history, handoffs and checkpoint references even after cleanup.
- [x] In real Git verify clean removal and retention for an unverified merge, changed ownership, dirty, untracked or ignored files worth preserving and a branch advanced after merge. Confirm that repeating cleanup cannot remove unrelated work.

## Comments

### 2026-12-21 · Implementation and verification

Ordinary merges, conflict recovery and replay of a landed merge share the same cleanup checks. Stintwork pairs the branch creation reflog with a marker in the linked worktree’s Git directory and checks the directory identity, registration, checkpoint, merge ancestry and resolved ticket again before removal. Git removes the worktree without force. A ref transaction checks both tips before deleting the branch.

Stintwork keeps uncertain resources, including older worktrees without ownership evidence. The only disposable ignored file is the unchanged local ignore file Stintwork writes. The original stint records the reason for retention alongside its merge result. The conversation and ticket progress show the full path and branch, or just the remaining branch if the worktree was removed. Handoffs and checkpoint references remain available.

- A focused Vitest run passed 237 tests across 11 files covering Git worktrees, stint replay, ticket authorization, scheduling, merges, restart, conversation and translations. The first ignore-file fixture had removed its own ignore rule. Keeping the rule while editing the file exercised the intended ignored-file case.
- With the asynchronous ref transaction and additional coverage, 19 real Git cleanup tests and 6 ticket conversation tests passed. They cover unverified results, changed ownership, hidden and staged edits, ignored and untracked files, advanced branches, locked refs and repeated cleanup after name reuse. The ten-ticket dependency graph and the finished-ticket stage preview and approval success fixture also passed on rerun. The graph left no ticket worktrees or branches and retained the checkpoints in work item history.
- Web build and all 14 Playwright ticket selection cases passed at 1440, 1024, 768, 390 and 360 CSS px in English and Simplified Chinese, with both colour schemes at 1440 and 390. Reviewed the 1440 and 390 screenshots in both languages for keyboard focus, warning text and long paths. Screenshots remain under `packages/web/coverage/e2e/ticket-10/`.
- Typecheck, formatting, lint (16 warnings and 7 infos) and Git diff checks passed. The full suite was not run.
- After marking the ticket resolved, all 44 work item and ticket parsing tests passed.
