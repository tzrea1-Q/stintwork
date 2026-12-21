# 07 — Pause on a ticket merge conflict and verify manual recovery

Status: ready-for-agent
Blocked by: 04

## What to build

Show exactly which merge needs attention and let the developer complete it manually without losing the order of other results.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Record the ticket, both branches and original commit IDs. Show conflicting paths, progress and recovery choices. Pause starts and further merges for this work item. Let already running agents finish and checkpoint on their own branches. Preserve their merge order.
- [ ] After manual resolution require a completed merge, both original commits reachable on the work item branch, a clean work item worktree and the ticket resolved there. Explain each unmet condition and preserve the work while waiting.
- [ ] Force competing edits to one line in real Git while peers run. Show an unfinished merge, a missing parent, a dirty tree and an unresolved ticket each prevent continuation. Demonstrate verified manual recovery resumes only remaining authorized work in order. Keep Review and Ship conflict handling unchanged.
