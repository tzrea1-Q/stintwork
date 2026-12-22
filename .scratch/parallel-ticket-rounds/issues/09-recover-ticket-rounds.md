# 09 — Reconcile ticket stints and merges on server restart

Status: resolved
Blocked by: 05, 06, 08

## What to build

Reopen a project after a server restart with the same authorization, unfinished stints and pending merges. Show where recovery is uncertain before allowing another writer.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Reconcile the recorded scope, frozen membership, starts, stint identities, checkpoints, merge order and conflict attempts against actual worktrees and Git history before dispatch. Count unfinished stints and reservations before filling places.
- [x] Resume eligible stints in place with their recorded sessions, brief, executable and permissions under decision 0012. Keep restored requests unavailable until a live callback exists. Preserve pauses, safe fallback and the one automatic attempt limit. Block unsafe writes with a specific reason if ownership or progress is uncertain.
- [x] Restart with open and waiting stints, after a checkpoint before merge, after a merge before success is recorded and during conflict recovery. Recognize an already landed result by ancestry and ticket state. Compare actual requests, identities, branch tips, checkpoints and merge order before and after.
- [x] Use real Git and controlled agents to prove there is no duplicate start, writer, checkpoint, merge or automatic resolution attempt. Repeat with limited approvals and a paused failure to show neither membership nor authorization expands.

## Comments

### 2026-12-21 · Implementation and verification

Recovery checks the work item under its writer lock before dispatch. It accounts for unfinished stints and reservations, compares recorded authorization and frozen membership with the stint logs, and checks branches, checkpoints, merge history and conflict attempts against Git. Uncertain ownership or progress blocks writes with a reason. An already landed merge needs both ancestry and a resolved ticket before the queue advances.

- Real Git and controlled ACP agents exercised two restarts with five occupied places. Tests compared session and stint identities, briefs, executables, permissions and requests. Restored requests stayed unavailable until a live callback existed. Single-ticket and round approvals kept their bounds, all-ticket approval refilled available places and a failed fallback stayed paused.
- Crash fixtures covered a checkpoint before the stint ending, queued merges, a landing before its success record and conflict recovery alongside a peer. Tests checked branch tips, checkpoint counts, merge order and parents, and verified that recovery neither duplicated a writer nor repeated an automatic conflict attempt. Missing or contradictory evidence blocked unsafe dispatch.
- Two overlapping development runs passed 425 of 426 and 177 of 179 tests. Cancelling launchers before draining pending checks fixed the shutdown failure. All 16 focused shutdown and cleanup tests then passed. Checking process markers and Git state under the existing owner fixed both reservation cases. Both passed in isolation and in the final run.
- The final focused Vitest run passed all 83 tests across ticket recovery, ticket authorization, ticket sequence flow and core stint replay, including 12 restart cases. Typecheck, lint (16 warnings and 7 infos), formatting and Git diff checks passed. The full suite was not run.
- After marking the ticket resolved, all 44 work item and ticket parsing tests passed.
