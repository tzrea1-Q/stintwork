# 10 — Remove only safely merged ticket worktrees and branches

Status: ready-for-agent
Blocked by: 02

## What to build

After a verified merge, remove temporary ticket resources when safe. Tell the developer what remains and why so they can recover their work.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Prove Stintwork created the ticket worktree and branch, the intended result was verified, no files need preserving and no commits remain unmerged. Recheck before removing anything. Leave the work item and main checkouts intact.
- [ ] Keep resources with uncertain ownership, outstanding edits, files to preserve or commits ahead of the merge. Identify the retained path or branch and reason in the conversation. Preserve stint history, handoffs and checkpoint references even after cleanup.
- [ ] In real Git verify clean removal and retention for an unverified merge, changed ownership, dirty, untracked or ignored files worth preserving and a branch advanced after merge. Confirm that repeating cleanup cannot remove unrelated work.
