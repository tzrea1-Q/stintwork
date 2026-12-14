# 11 — Keep the server responsive during long stints

Status: resolved
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the server spent 140–190 ms on every stint log entry: `updateStint` in `packages/server/src/index.ts` calls `indexStints(readProjectFiles().files)` to recompute `reviewRound` (added by ticket 08) and again when the sequence changes. Over 33 logs (7 MB) and about 10,000 events, that blocked the event loop for about 25 minutes, delayed approvals and replies, and made the interface lag. Make per-event work independent of how many stint logs the project has.

## Acceptance criteria

- [x] Appending a stream event to a running stint does not reread or reparse other stint logs. `reviewRound` and the sequence state are recomputed only for events that can change them (stint start and finish, findings, finding decisions, checks, intents), from an index kept current incrementally or cached and invalidated by those events.
- [x] Snapshots stay identical to the current behaviour: a public-action test compares `reviewRound` and the sequence across a fix and re-review round, a restart and a concurrent second work item.
- [x] A test with at least 30 stint logs of realistic size shows that handling a streamed agent message does not call the full index, and a timing guard keeps median per-event handling under 10 ms in that fixture.

## Comments

2026-12-14 — Claude: Implemented by Codex (`5099c60`) and verified outside the sandbox.
- The server keeps each work item's stints in memory, rebuilt when the project is reindexed. A streamed event updates only its own stint, and the sequence, Review round and attention items are recomputed only when a field they read changes (status, waiting, stopped turn, findings, handoff, cause, unattended finish or a permission event). The stint summary list is rebuilt only for non-stream entries.
- `review-gate.test.ts` covers a fix and re-review across two work items and a restart with snapshot equality, and a 30-log fixture asserts a streamed message never calls the full index, with a generous median timing guard.
- Checks: the server, core and agents suites show no failure that the base revision does not also show when run the same way. The remaining failures are live-connection, file-watching and SIGKILL cases. Closing the file watcher takes 6–8 s on this machine at the moment (measured in `stop()`), which pushes `afterEach` past its 10 s limit on base and on this branch alike.
