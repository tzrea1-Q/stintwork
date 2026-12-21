# 04 — Run a ticket round with at most five unfinished stints

Status: ready-for-agent
Blocked by: 01, 02, 03

## What to build

Start independent members of an authorized ticket round together. Show their progress in Implement and merge their results one at a time while the other agents keep working.

[Spec](../spec.md#what-can-start) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Reserve a place and a unique ticket before launch. Enforce five unfinished stints per work item across automatic and manual requests, including retries and recovery. Concurrent requests cannot claim the same ticket or last place twice. Separate work items have independent limits.
- [ ] Count stints waiting for a reply, plan or permission and interrupted stints. A finished stint frees its place even while its merge waits. Exclude that ticket from new starts. Refill from eligible round members in ascending number order.
- [ ] Serialize merges per work item in recorded completion order, breaking ties by ticket number. Verify each result before credit. Stop new starts and merges on a conflict. Show ticket progress, blockers, active count, waits, pending merges and verified results beside the selected exchanges.
- [ ] Use real branches and controlled ACP finishes. Hold five of six independent tickets open including waits, race duplicate requests and prove 06 waits for a place. With 07 blocked by 01, freeze all six initial members and show 07 stays outside after 01 merges. Verify simultaneous finishes, ordered ancestry and stopping at the round boundary.
