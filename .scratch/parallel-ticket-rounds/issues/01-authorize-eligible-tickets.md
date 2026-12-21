# 01 — Preview and authorize the eligible tickets

Status: ready-for-agent
Blocked by: none

## What to build

Let the developer see exactly which local Markdown tickets can start when approving Tickets or continuing Implement. Keep the existing choices for all tickets, one ticket round or one eligible ticket.

[Spec](../spec.md#what-can-start) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Use the work item worktree for eligibility. Require an unresolved `ready-for-agent` ticket with all blockers resolved. Recheck on each start and skip deferred work while independent tickets qualify.
- [ ] Show the eligible numbers before authorization. Record the full round in ascending number order even if it exceeds five. Rechecking eligibility can withhold a member but cannot add another. An exhausted round needs fresh authorization.
- [ ] Allow any eligible single ticket, including one other than the lowest number. Reject a stale or blocked choice without substituting another. Show the recorded scope, remaining work and why starts have paused.
- [ ] Exercise both entry points with six eligible tickets and a seventh blocked by 01. Show which tickets each scope allows as statuses change. Cover missing blockers, cycles, unreadable tracker data and the available next action. Keep GitHub Issues sequential.
