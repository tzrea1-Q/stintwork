# 05 — Start newly eligible tickets as soon as their blockers merge

Status: resolved
Blocked by: 04

## What to build

Under all-ticket authorization, give each new agent its direct blockers’ work and handoffs as soon as a place opens. Other stints can still be running.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Whenever a place opens or a merge is verified, fill available places with eligible tickets in ascending number order. Continue until all tickets are resolved or no authorized work can progress. Check current work item files and require verified merges for blockers being implemented. Keep single-ticket and frozen-round limits intact.
- [x] Include the handoff and checkpoint reference for each merged direct blocker in the new brief. Flag missing evidence explicitly and never substitute an unrelated latest stint. Branch from the tip at launch.
- [x] On the walkthrough graph hold 01, 02, 03, 04 and 07 open. Resolve and checkpoint 07, hold its merge and prove 09 waits. Verify 09 starts from the updated tip as soon as 07 merges with the other four still open.
- [x] Finish 01 and 02 separately. Check 05 waits for both verified results and receives both handoffs and checkpoint references. Exercise live updates and history, including a status-only change and missing evidence.

## Comments

### 2026-12-21 · Implementation and verification

All-ticket authorization now fills up to five local Implement places in ticket number order. The server rereads the work item files when a place opens and after each verified merge. A resolved status alone cannot release dependants of an isolated ticket stint. The server checks the blocker set again before launch and checks the ticket checkpoints against the work item history. Single-ticket and frozen-round authorizations keep their original limits. GitHub Issues remains sequential.

Each direct blocker has a labelled handoff and checkpoint in the brief. Missing evidence is identified by ticket number. The brief keeps one checkpoint for the changed-path comparison. A retry leads with the same ticket’s previous progress.

- The controlled fake ACP walkthrough used real Git worktrees and merges. Tickets started in order 01, 02, 03, 04, 07, 09, 05, 06, 08, 10. Peak unfinished count was five. Holding 07 after checkpoint kept 09 waiting. After verification, 09 forked from the updated tip with the original four peers still open.
- A status-only commit for 02 and a verified merge for 01 left 05 waiting. Holding the 02 merge also kept 05 waiting. After verification, 05 forked from the new tip with both handoffs and checkpoint references. WebSocket events and HTTP history agreed on the briefs. Every direct blocker was verified before its dependant started and its checkpoint was an ancestor of that dependant’s base. All ten checkpoints reached the work item branch and main stayed unchanged.
- Separate cases covered missing evidence with an unrelated latest handoff, a changed blocker during dependency setup, limited authorizations, conflicts and GitHub sequencing.
- The final focused Vitest run passed 126 tests across 14 core and server files. Typecheck, lint, Biome formatting on the changed TypeScript files and Git diff checks passed. Lint reported 16 warnings and 7 infos. The full suite was not run. Maintainer acceptance of the complete walkthrough belongs to ticket 12.
- Another 44 work item and ticket parsing tests passed across two core files after updating this ticket.
