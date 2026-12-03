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

### 2026-12-03 — Codex (incomplete)

The existing ten-worktree start fixture measured start 8,098.3 ms and event-loop p99 1,303.4 ms; the streaming part measured 11.7 ms p99 and a 1.3 ms reply. The start assertion is enabled and remains red. No setup phase is excluded from the measurement.

Cached local approval-history results by the resolved checkout and worktree HEAD identities plus the existing approval and checkout-text inputs. Packed refs are supported; shallow repositories, replacement refs, grafts, unusual layouts and relevant Git environment overrides fall back to an uncached Git history read. A comparison checks project indexing, approvals and Review evidence after file, ref, approval and packed-ref changes against independently rebuilt project files and uncached approvals. Its final no-Git assertion remains red: Review evidence still launches `show-ref`, `rev-parse`, `merge-base` and `diff` for an unchanged worktree. The start path also still performs synchronous full-project reads and refreshes. This does not yet satisfy ticket 26; no claim is made that the complete server snapshot was verified by this narrower comparison.

The seven approval-history tests and eight focused watcher/file-cache tests passed (the watcher tests used polling because native watches report `EMFILE` in the sandbox). Twelve preparation tests passed, including Stop during dependency setup. Native watcher tests produced five `EMFILE` failures; the following socket cases failed with `listen EPERM`: `worktree ticket edits push a snapshot within 1 second` (both startup variants) and `main spec edits push a divergence warning naming the worktree, and restoring them clears it`. The coordinator must run these outside the sandbox. Repository typecheck, lint and format:check passed before the final test additions; final checks are recorded below when complete.

Final focused recovery coverage passed all four conversational reply-recovery variants. The full-rebuild comparison passed its file/ref/approval/packed-ref equality checks and the no-Git approval-history check; it then failed as intended on six Git processes from unchanged Review evidence. The start p99 test remains failing. Repository typecheck, lint and format:check passed.

### 2026-12-03 — Codex follow-up

Moved Git HEAD/ref identity reads into a shared module, including packed refs and conservative fallbacks, and used them for the project branch and main commit. Review-risk results now use main/work-item ref identities; immutable changed-path pairs use a bounded cache. Divergence caching includes the creation base, relevant working-tree metadata, scoped Git-index entries, attributes and effective configuration. Unsupported, split or sparse indexes and uncertain configuration fall back to Git. Discovery preserves unrelated worktrees' cached bases, and read-only Git commands do not refresh the index. Watcher batches coalesce within a tick; lifecycle callers that immediately use the snapshot retain synchronous refreshes. The start path yields between expensive preparation stages, and workflow-index checks use asynchronous Git while retaining cancellation checks.

The unchanged ten-worktree start fixture measured 1,040.2 ms p99 after shared identities, 461.9 ms after Review caching, 164.8 ms after narrowing discovery invalidation, and 142.9 ms after refresh batching. Subsequent scoped-index and shared-ref improvements produced isolated passing start p99 values of 74.3, 77.7, 93.6, 96.9 and 87.4 ms; the final run took 1,089.6 ms total. No setup step was excluded. The latest repeated run measured streaming p99 12.5 ms and reply POST 1.3 ms. Intermediate runs included 173.3 and 110.4 ms outliers, so the threshold has limited headroom and the coordinator's outside-sandbox replay remains important.

A follow-up CPU profile after an above-target run showed 0.136 s self time in synchronous spawn, 0.114 s in `lstat` and 0.076 s in `readdir`; `refresh`/`readSnapshot` used 0.285 s total, `indexProject` 0.184 s, and remaining Git included cold Review-risk and worktree discovery calls. The comparison now checks cached versus uncached project/Review data after file, ref, staged-index, approval and packed-ref changes, verifies no Git on unchanged work items, and compares settled server snapshots to a newly rebuilt server, including same-commit branch switches and a main-ref advance.

Affected server tests: 89 passed across approval, identities, preparation, workflow writes, close-stage, gates and shipping; 13 focused file/watcher tests passed with polling; four conversational recovery cases passed; 13 Git tests passed. The previously observed socket-binding failures for outside-sandbox verification are `worktree ticket edits push a snapshot within 1 second` (both startup variants) and `main spec edits push a divergence warning naming the worktree, and restoring them clears it`. Native file watches produced `EMFILE` in the sandbox, so focused watcher tests used polling. Repository typecheck, lint and format:check passed. Status remains unchanged; no commit was made.

The targeted stint-preparation run also passed 11 cases and could not run `HTTP preparation disconnect cancels before download and a new request retries` because binding a socket returned `EPERM`; the coordinator should run that case outside the sandbox too. Remaining limitation: non-stint refreshes still rebuild the complete `indexProject` snapshot, and several start validations still make unhinted project reads. Git and divergence work is cached, and the fixture meets its latency threshold, but the requested per-work-item project indexing is not implemented; ticket 26 is therefore not fully complete.

After the final cache-key safety changes, the isolated fixture passed at 91.9 ms start p99 and 1,063.9 ms total; streaming measured 12.0 ms p99 and the reply POST 1.3 ms. The focused preparation run passed 11 cases; `HTTP preparation disconnect cancels before download and a new request retries` remains an outside-sandbox socket check. As noted above, non-stint refreshes still run a full `indexProject` rebuild, so the ticket's requirement to avoid rebuilding the complete project for every watcher batch is not yet met, despite the passing latency and snapshot tests.

### 2026-12-03 — Codex cancellation follow-up

Reproduced the three reported cancellation regressions: the new cancellation checks after asynchronous workflow-index checks could return before inherited agent assignments were written or committed. Once a worktree exists, setup now completes the inherited-agent commit before observing cancellation; the existing checks before worktree creation and after that commit remain. Added coverage for cancellation during both asynchronous index checks, alongside the existing worktree and brief boundaries. All six cases pass and verify the clean committed workflow and successful retry.

The unchanged ten-worktree responsiveness test ran three times in isolation: start p99 was 99.7, 72.6 and 100.9 ms, respectively; the third missed the 100 ms assertion. Streaming p99 was 11.8–12.0 ms and reply POST 1.3–1.5 ms. No step was excluded. The full stint test had 50 passes and 11 failures: three cannot bind sockets (`HTTP start streams ACP messages over WebSocket in durable log order and ends finished`, `rich events and pending permission frames broadcast in durable order and a live HTTP answer reaches ACP`, and `HTTP preparation disconnect cancels before download and a new request retries`). Eight selected-launch variants also failed, including on an isolated rerun: four timed out waiting for finished and four returned 201 instead of the expected 503. Their cause has not been established here. The worktree-readiness, workflow-writes, gates and ship tests passed (68 tests); repository typecheck, lint, format:check and git diff --check passed.
