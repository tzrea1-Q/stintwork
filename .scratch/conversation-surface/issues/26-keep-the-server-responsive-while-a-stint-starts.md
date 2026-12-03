# 26 — Keep the server responsive while a stint starts

Status: ready-for-agent
Blocked by: 25

## What to build

Ticket 25 removed the event-loop stalls caused by streaming and replies. Starting a stint still blocks the server. With ten work item worktrees, the start fixture in `packages/server/src/stream-responsiveness.test.ts` measures start at 5.7–8.2 s with event-loop p99 of 1,068–1,858 ms. On the replay project with 13 worktrees, `GET /api/health` takes 2–10 s while a stint is being prepared. During that time, live updates and other requests wait.

Codex's CPU profile on ticket 25 attributed the stall to snapshot refreshes during preparation:
- 7.85 s of self time in synchronous child-process spawn.
- 7.17 s total in `refresh`/`readSnapshot`.
- 3.33 s in `branchRiskyPaths`.
- 1.86 s in `projectLocalApprovals`.
- 1.80 s in project-file reads.

`ensureWorktree` and dependency installation already run asynchronously.

Make snapshot refreshes non-blocking:
- Run review-evidence Git (`branchRiskyPaths`, `workItemFilesDiverged`, approval history) asynchronously. Cache results keyed on the inputs that decide them, such as HEAD and ref SHAs plus the approval records, so an unchanged work item does no Git at all.
- Refresh only the work items whose files or refs changed. Do not rebuild the whole project for every preparation phase or watcher batch.
- Coalesce refreshes that overlap, so that at most one runs and one more is queued.
- Avoid full project-file reads on the start path. Read the files that the change touched.

Snapshot correctness comes first. Every field must equal a full rebuild once the refresh settles. Cancellation and recovery behaviour must stay unchanged.

## Acceptance criteria

- [ ] The `test.todo` in `stream-responsiveness.test.ts` becomes a passing test. Starting a stint, including worktree creation, the workflow agent assignment and an offline install, keeps event-loop p99 below 100 ms in the ten-worktree fixture.
- [ ] A test changes refs, files and approvals, then shows that the incremental snapshot equals a full rebuild. Unchanged work items run no Git.
- [ ] Existing recovery, cancellation, preparation and snapshot tests pass.
- [ ] The coordinator repeats the health probe on the replay project with 13 worktrees while a stint starts and records the result in Comments.

## Comments
