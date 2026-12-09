# 27 — Start a stint without any visible stall

Status: ready-for-agent
Blocked by: 26

## What to build

Ticket 26 cut the server stall while a stint starts from seconds to a fraction of a second, but did not reach its original 100 ms target. Measurements from 2026-12-03:
- The start fixture with 100 work items and 10 worktrees measures event-loop p99 of 140–174 ms.
- On the replay project with 13+ worktrees, `GET /api/health` stalls up to 0.55 s during the first second of a start.

The ticket 26 profile shows three sources:
- Watcher and metadata refreshes run before the start handler's asynchronous seeds and fall into synchronous worktree discovery, divergence-base lookup and risky-path scanning.
- Directory scans (`readdir`, `lstat`) run during full, unhinted rebuilds.
- Synchronous process spawns remain.

Remove the remaining stall without weakening snapshot correctness:
- While a seed for a work item is in flight, refreshes reuse the previous evidence for that item instead of computing it synchronously, then refresh once the seed settles.
- Server-initiated refreshes pass their changed paths wherever they are known, so that full rebuilds become rare.

## Acceptance criteria

- [ ] `stream-responsiveness.test.ts` asserts start p99 below 100 ms with 100 work items and 10 worktrees, and passes in three consecutive isolated runs.
- [ ] The snapshot comparison against a full rebuild still passes, including while a seed is in flight.
- [ ] The coordinator's replay probe shows `GET /api/health` below 150 ms throughout a start.

## Comments

### 2026-12-07 — Claude

A source the ticket 26 profile did not list: on the developer's Mac, closing the project's file watcher blocks the event loop. Timed around `watcher.close()` in `stop()` during the WebSocket case of "Stop mid-turn" (12 directories, 20 paths): 1.1–25 s over ten runs at 6c5f8db and 1.4–60.7 s over ten runs at 459107d plus ticket 43. This is what makes the live HTTP and WebSocket server tests time out in `afterEach` here, on old and new code alike.

Not yet measured: whether `watcher.unwatch()`, which a running server also calls, blocks the same way. Measure it first when this ticket starts. If it does, it may explain part of the start stall.
