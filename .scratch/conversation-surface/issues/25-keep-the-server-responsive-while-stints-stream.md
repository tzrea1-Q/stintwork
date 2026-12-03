# 25 — Keep the server responsive while stints stream

Status: ready-for-agent
Blocked by: none

## What to build

The 2026-12-03 replay comparison found that the project server's event loop blocks for seconds while a stint runs. Measurements were taken on the replay project, with the reference replay agent registered as Codex:

- While a stint started and streamed the `showcase` transcript, `GET /api/health` polled every 0.5 s took 2–13 s per request with one worktree, and 3–24 s with 13 worktrees.
- During an ordinary reply turn on a waiting stint (no preparation), health requests took 1.6–15 s. `POST /api/stints/:id/replies` took 6–10 s to return 202, so the composer stayed locked with the sent text for that long.
- Once the turn ended, health took about 1 ms.
- A full `createProjectFiles(...)()` read of this project takes about 0.4 s and `indexStints` about 30 ms. Request handlers such as replies call `indexStints(readProjectFiles().files)`, and the snapshot refresh re-reads the project. If either runs per streamed chunk, it would explain the stalls.

The same blocking delays live snapshots. Earlier the same day, live updates stopped reaching the browser entirely while 16 worktrees existed.

Find the synchronous hot path with a CPU profile and remove it:
- Streaming a turn must not re-read or re-index the whole project per event.
- Request handlers for one stint must read that stint's state, not the whole project.
- Snapshot refreshes during streaming must be bounded (coalesced) and must not run synchronous Git or full-tree reads on every append.

Keep live output arriving promptly and keep snapshots correct.

Separately, the composer should clear immediately on send and show the reply as a queued bubble, as the reference does (optimistic). Server rejection (409 or an error) restores the text with the reason. Keep the existing duplicate-id and ordering guarantees.

## Acceptance criteria

- [ ] A server test streams a turn of at least 200 message chunks through the fake agent in a project with at least 10 work item worktrees. It measures event-loop delay (for example `perf_hooks.monitorEventLoopDelay`), and the p99 stays below 100 ms during the turn. A reply POST during the turn returns within 200 ms.
- [ ] Snapshots still reflect every event, and live clients receive updates during streaming. Existing recovery, permission and reply ordering tests pass.
- [ ] The composer clears on send, shows the queued bubble immediately, and restores the text on rejection. There are unit tests and a browser spec.
- [ ] The coordinator repeats the health-latency probe on the replay project with 13 worktrees and records the result in Comments.

## Comments
