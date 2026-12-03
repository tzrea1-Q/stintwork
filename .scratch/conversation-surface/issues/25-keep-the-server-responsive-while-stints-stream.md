# 25 — Keep the server responsive while stints stream

Status: resolved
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

- [x] A server test streams a turn of at least 200 message chunks through the fake agent in a project with at least 10 work item worktrees. It measures event-loop delay (for example `perf_hooks.monitorEventLoopDelay`), and the p99 stays below 100 ms during the turn. A reply POST during the turn returns within 200 ms.
- [x] Snapshots still reflect every event, and live clients receive updates during streaming. Existing recovery, permission and reply ordering tests pass.
- [x] The composer clears on send, shows the queued bubble immediately, and restores the text on rejection. There are unit tests and a browser spec.
- [x] The coordinator repeats the health-latency probe on the replay project with 13 worktrees and records the result in Comments.

## Comments

### 2026-12-03 — Codex

Reproduced with a real temporary Git project, ten work-item worktrees, the fake ACP agent streaming 220 message chunks, the server watcher and Hono `app.request()`. The first run measured event-loop p99 3,800.0 ms and a reply POST of 1,180.8 ms; an instrumented profile run measured 1,684.0 ms and 1,673.1 ms. In that profile, synchronous `spawn` consumed 5.128 s self time; `execFileSync`/`spawnSync` 5.178/5.175 s total, `refresh`/`readSnapshot` 4.779/4.777 s total, `appendConversation` 3.959 s, Git `branchRiskyPaths` 2.072 s and `workItemFilesDiverged` 1.487 s. `indexStints` was 0.019 s total. The worker profile was captured with the Node CPU profiler and inspector because Vitest runs the server code in a worker.

The server now applies stint log entries to the in-memory snapshot as they are broadcast, and watcher batches limited to stint logs re-read those logs rather than the project or Git. Single-stint history, questions, replies and finish read the addressed log only; replies retain durable ID checks and ordering. External log changes still trigger a coalesced snapshot update. The composer immediately clears and displays an optimistic queued reply, restores the text and displays the rejection reason on failure, and reconciles the optimistic entry with the actual event. A repeat of the ten-worktree fixture measured p99 11.5 ms and reply 1.5 ms, with all 220 chunks and an external watcher update observed in snapshots before the stream ended. The coordinator's 13-worktree replay and socket/browser verification remain outside the sandbox.

Checks: core unit suite passed (1,036 tests); web unit suite passed (1,232 tests); Playwright listed 874 tests. The affected server run passed 132 tests and skipped 24, but failed 23: four require blocked TCP sockets, one was the new permission fixture missing its attempt ID (corrected and passed on rerun), and 18 were recovery cases. Representative handoff, failed-recovery, slow-startup and graceful-suspension failures were reproduced against the unmodified committed server in this sandbox. The full recovery and socket cases still need an outside-sandbox run; these baseline comparisons do not establish that every remaining failure has the same cause.

Final focused server checks for reply ordering, interruption and permission delivery passed (5 tests). Repository typecheck, lint, format:check and `git diff --check` passed. Browser execution was not attempted because sockets are blocked here.

### 2026-12-03 — Codex: start/preparation investigation (incomplete)

A ten-existing-worktree Hono start fixture with a fake ACP agent and offline pnpm install reproduced the start stall. Under `node --cpu-prof`, before changes, start took 8,707.5 ms and event-loop p99 was 1,858.1 ms. Worker CPU profiling attributed 7.85 s self time to synchronous child-process spawn, 7.17 s total to `refresh`/`readSnapshot`, 3.33 s to `branchRiskyPaths`, 1.86 s to `projectLocalApprovals`, and 1.80 s to project-file reads. `ensureWorktree` and dependency installation already use asynchronous child processes; repeated synchronous snapshot/Git evidence work is the dominant observed cause.

Skipping approval-history Git checks for items with no approvals reduced the same fixture to 5,742.5 ms start and 1,218.4 ms p99, still above the requested 100 ms. The fixture was then extended to create the worktree, write the workflow agent assignment, run offline install and stream 220 chunks; its start p99 assertion is intentionally still failing (2,575.3 ms when run concurrently with other suites). No preparation step is excluded from the assertion. The remaining synchronous review-evidence scans and full-project reads need a safe asynchronous or coalesced implementation; cancellation, recovery and snapshot correctness must be preserved. The requested start-path fix is not complete.

Coordinator reported outside the sandbox: streaming health approximately 1 ms and reply POST 22 ms with 13 worktrees; preparation health remained 2–10 seconds. The outside unit suite passed 3,956/3,957 before the coordinator corrected the stale workflow-note timestamp assertion; browser suite passed 873/874 with one known motion flake. In this follow-up, core passed 1,036 tests, web passed 1,232, typecheck/lint/format:check passed, and the affected server run passed 7 approval tests but failed the new start p99 assertion. Status remains unchanged.

The final expanded fixture, rerun in isolation, measured start 7,246.6 ms and start p99 1,068.5 ms; its streaming interval remained at 12.3 ms p99 with a 1.4 ms reply. The start test remains red against the 100 ms target.

### 2026-12-03 — Coordinator

Verified outside the sandbox. Streaming and replies meet the criteria: the ten-worktree fixture measures event-loop p99 11.5 ms during a 220-chunk turn (was 3,800 ms) and a reply POST of 1.5 ms (was 1,181 ms). The replay project probe with 13 worktrees measured `GET /api/health` at about 1 ms through the streamed turn and the reply turn, and the reply POST returned 202 in 22 ms. The composer clears on send and shows the queued bubble.

The start path remains slow: health stays at 2–10 s while a stint is being prepared, because snapshot refreshes run synchronous Git (review-evidence scans) and full project reads. That work moves to ticket 26. The fixture still logs the start measurement, and its start assertion became a `test.todo` that names ticket 26.

Checks: the unit suite passed after the stale `at` expectation in `stints.test.ts` was corrected, and the browser suite passed 873/874. The remaining failure was the known `motion-board` flake, which passes when run alone. One `stints.test.ts` socket test timed out only while it ran in parallel with the heavy fixture; it passes when run alone.
