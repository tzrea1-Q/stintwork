# 06 — Retry a failed ticket without stopping independent work

Status: ready-for-agent
Blocked by: 04

## What to build

Keep the failed ticket’s edits and prior attempts available. Explain why it stopped and let the developer retry that ticket while independent work continues.

[Spec](../spec.md#one-conversation-several-stints) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Pause only the affected ticket on a failed start, failed stint or unresolved ending. Preserve its work and checkpoint when safe. Keep dependants blocked and allow independent tickets to start, finish and merge. Never automatically retry a failure.
- [ ] Distinguish an interruption from an ending. A reply continues the same interrupted stint, which still occupies a place. An explicit retry checks eligibility, capacity and ownership, protects prior edits and leads the brief with this ticket’s progress.
- [ ] Fail 01 after an edit using a controllable agent and real Git. Verify 05 waits while 07 merges, then retry 01 and check the preserved edit, brief, earlier attempt and final ancestry. Race retries at capacity and verify no duplicate writer. Cover failure before launch and an unresolved ending.
