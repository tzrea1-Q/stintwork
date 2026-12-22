# 03 — Direct conversation actions to the intended ticket stint

Status: resolved
Blocked by: none

## What to build

Keep one work item conversation. Let the developer inspect a ticket’s exchanges and earlier attempts, switch requests and act on the intended stint even when the selection changes.

[Spec](../spec.md#one-conversation-several-stints) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Identify the ticket and stint in Implement history and on each attention item. Keep other requests reachable above the composer. Keep history read-only and preserve the stage timeline.
- [x] Bind replies, busy-turn queues and interruptions to the selected stint. Bind question, plan and permission decisions to the originating live request. Reject stale targets after selection changes or reconnects. Interrupting leaves the stint open without a checkpoint.
- [x] Apply model, effort and permission changes at their usual time to the selected stint and future starts. Preserve every other open stint’s settings and requests. Never raise permissions automatically.
- [x] Use simultaneous requests in conversation fixtures and verify delivery at the receiving agent boundary. Switch tickets, queue a message, interrupt and reply, change settings and reconnect. Assert the other requests survive and stale actions reach nobody. Keep existing single-stint flows working.

## Comments

**2026-12-21 · Codex**

The Implement timeline shows the selected ticket’s exchanges and earlier attempts, with all history available in the same conversation. Snapshots and live updates retain peer stints. Requests identify their source. Switching to a request selects its stint, while a busy ticket can receive a queued reply or interruption independently. A change to model, effort or permission targets that stint and future starts. Explicit changes are ordered by the time of the choice, even when the selected stint started earlier.

- A four-stint fixture exercised simultaneous questions, plans and permissions, including identical request IDs on different stints, a busy turn, a previous attempt, switching, settings, stale actions and reconnects. The server test used two work items on one project server to verify delivery in two controllable fake ACP processes. They checked prompts, choices, model, effort and permission mode. The interrupted stint stayed open without a checkpoint. Scheduling multiple tickets on one work item belongs to ticket 04.
- Focused Vitest runs passed 958 core and web tests across 45 files and 347 server tests across 14 files, including recovery, single-stint interactions and sequential GitHub execution. Four failures reproduced on 94e462f were corrected in test data by supplying ready ticket status and missing merge translation samples. The full suite was not run.
- All 85 Playwright cases passed across ticket stints, ticket sequence, permission panel, conversation replies and composer settings. The 14 ticket stint cases also passed after switching the fixture to the project index. Checked keyboard selection, focus and layout in English and Simplified Chinese at 1440, 1024, 768, 390 and 360 CSS px, including light and dark at 1440 and 390. Reviewed screenshots at 1440 and 390 in both languages. Screenshots under packages/web/coverage/e2e/ and build output remain ignored.
- Core and web builds, typecheck, lint including licence headers, format check and git diff --check passed. Lint reported 16 existing warnings and 7 informational diagnostics. Used the main checkout’s matching Biome 2.5.15 executable because the native binary was missing here.
