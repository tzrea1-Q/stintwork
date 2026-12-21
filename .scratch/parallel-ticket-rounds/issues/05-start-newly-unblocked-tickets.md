# 05 — Start newly eligible tickets as soon as their blockers merge

Status: ready-for-agent
Blocked by: 04

## What to build

Under all-ticket authorization, give each new agent its direct blockers’ work and handoffs as soon as a place opens. Other stints can still be running.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Whenever a place opens or a merge is verified, fill available places with eligible tickets in ascending number order. Continue until all tickets are resolved or no authorized work can progress. Check current work item files and require verified merges for blockers being implemented. Keep single-ticket and frozen-round limits intact.
- [ ] Include the handoff and checkpoint reference for each merged direct blocker in the new brief. Flag missing evidence explicitly and never substitute an unrelated latest stint. Branch from the tip at launch.
- [ ] On the walkthrough graph hold 01, 02, 03, 04 and 07 open. Resolve and checkpoint 07, hold its merge and prove 09 waits. Verify 09 starts from the updated tip as soon as 07 merges with the other four still open.
- [ ] Finish 01 and 02 separately. Check 05 waits for both verified results and receives both handoffs and checkpoint references. Exercise live updates and history, including a status-only change and missing evidence.
