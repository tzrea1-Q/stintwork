# 11 — Keep the server responsive during long stints

Status: ready-for-agent
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the server spent 140–190 ms on every stint log entry: `updateStint` in `packages/server/src/index.ts` calls `indexStints(readProjectFiles().files)` to recompute `reviewRound` (added by ticket 08) and again when the sequence changes. Over 33 logs (7 MB) and about 10,000 events, that blocked the event loop for about 25 minutes, delayed approvals and replies, and made the interface lag. Make per-event work independent of how many stint logs the project has.

## Acceptance criteria

- [ ] Appending a stream event to a running stint does not reread or reparse other stint logs. `reviewRound` and the sequence state are recomputed only for events that can change them (stint start and finish, findings, finding decisions, checks, intents), from an index kept current incrementally or cached and invalidated by those events.
- [ ] Snapshots stay identical to the current behaviour: a public-action test compares `reviewRound` and the sequence across a fix and re-review round, a restart and a concurrent second work item.
- [ ] A test with at least 30 stint logs of realistic size shows that handling a streamed agent message does not call the full index, and a timing guard keeps median per-event handling under 10 ms in that fixture.
