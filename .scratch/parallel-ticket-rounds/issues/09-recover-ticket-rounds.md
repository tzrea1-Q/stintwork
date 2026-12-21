# 09 — Reconcile ticket stints and merges on server restart

Status: ready-for-agent
Blocked by: 05, 06, 08

## What to build

Reopen a project after a server restart with the same authorization, unfinished stints and pending merges. Show where recovery is uncertain before allowing another writer.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Reconcile the recorded scope, frozen membership, starts, stint identities, checkpoints, merge order and conflict attempts against actual worktrees and Git history before dispatch. Count unfinished stints and reservations before filling places.
- [ ] Resume eligible stints in place with their recorded sessions, brief, executable and permissions under decision 0012. Keep restored requests unavailable until a live callback exists. Preserve pauses, safe fallback and the one automatic attempt limit. Block unsafe writes with a specific reason if ownership or progress is uncertain.
- [ ] Restart with open and waiting stints, after a checkpoint before merge, after a merge before success is recorded and during conflict recovery. Recognize an already landed result by ancestry and ticket state. Compare actual requests, identities, branch tips, checkpoints and merge order before and after.
- [ ] Use real Git and controlled agents to prove there is no duplicate start, writer, checkpoint, merge or automatic resolution attempt. Repeat with limited approvals and a paused failure to show neither membership nor authorization expands.
