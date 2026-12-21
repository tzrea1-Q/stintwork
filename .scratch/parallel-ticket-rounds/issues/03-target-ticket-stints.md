# 03 — Direct conversation actions to the intended ticket stint

Status: ready-for-agent
Blocked by: none

## What to build

Keep one work item conversation. Let the developer inspect a ticket’s exchanges and earlier attempts, switch requests and act on the intended stint even when the selection changes.

[Spec](../spec.md#one-conversation-several-stints) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Identify the ticket and stint in Implement history and on each attention item. Keep other requests reachable above the composer. Keep history read-only and preserve the stage timeline.
- [ ] Bind replies, busy-turn queues and interruptions to the selected stint. Bind question, plan and permission decisions to the originating live request. Reject stale targets after selection changes or reconnects. Interrupting leaves the stint open without a checkpoint.
- [ ] Apply model, effort and permission changes at their usual time to the selected stint and future starts. Preserve every other open stint’s settings and requests. Never raise permissions automatically.
- [ ] Use simultaneous requests in conversation fixtures and verify delivery at the receiving agent boundary. Switch tickets, queue a message, interrupt and reply, change settings and reconnect. Assert the other requests survive and stale actions reach nobody. Keep existing single-stint flows working.
