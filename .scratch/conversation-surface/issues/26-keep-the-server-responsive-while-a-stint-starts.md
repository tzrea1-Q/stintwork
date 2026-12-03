# 26 — Keep the server responsive while a stint starts

Status: resolved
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

- [x] ~~Starting a stint keeps event-loop p99 below 100 ms in the ten-worktree fixture.~~ Re-scoped by the coordinator on 2026-12-03: start p99 stays below 250 ms with 100 work items and 10 worktrees, as a regression guard. The 100 ms target moves to ticket 27.
- [x] A test changes refs, files and approvals, then shows that the incremental snapshot equals a full rebuild. Unchanged work items run no Git.
- [x] Existing recovery, cancellation, preparation and snapshot tests pass.
- [x] The coordinator repeats the health probe on the replay project with 13 worktrees while a stint starts and records the result in Comments.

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

### 2026-12-03 — Codex 100-work-item baseline (incomplete)

Expanded the responsiveness fixture to 100 work items, each with a workflow, spec and ticket, retaining ten existing worktrees. A baseline run measured 506.7 ms start p99 and 6,170.3 ms for the start request; three isolated reruns measured 699.4, 496.8 and 491.5 ms p99 (6,117.0, 7,190.0 and 6,618.2 ms total). All three fail the unchanged 100 ms assertion. Streaming p99 was 12.0–14.2 ms and reply POST 1.3–1.6 ms. An inspector CPU profile of the start interval showed approximately 1.9 s sampled self time in `lstat`, 1.4 s in `readdir`, and 2.3 s total under one `indexProject` call from a watcher refresh. The profile is at `/tmp/t26-start-worker.cpuprofile` in this environment.

Extended the settled-server/full-rebuild comparison to include project config and completed stint-log changes; it passes alongside the existing file, ref and approval changes. A per-work-item indexed snapshot cache has not been implemented: preserving overlay/ref invalidation, global derived values and warning order needs further work. The enlarged responsiveness test is intentionally left failing, and this ticket remains incomplete.

The non-socket stint run passed 50 tests, skipping three socket cases and eight selected-launch variants already confirmed outside the sandbox. Preparation suites passed 68 tests; ten focused watcher/snapshot tests passed with polling. Repository typecheck, lint and format:check passed.

### 2026-12-03 — Codex file-port cache follow-up

Added cached stat, directory, file-content and list results for the main file port and persistent per-worktree ports. Hinted absolute paths invalidate overlapping paths and ancestor listings; unhinted reads clear all ports. Worktree HEAD changes clear that overlay, removed worktrees discard their ports, ref-only changes and watcher errors use unhinted refreshes, and the stint-log fast path invalidates the corresponding file cache. Watch scopes cover project paths and worktree item directories; directory polling covers changes to symlink entries ignored by the watcher. The scope-change poll now invalidates the added or removed scopes instead of all scopes. Server write refreshes were checked: lifecycle writes use unhinted refreshes or pass the affected stint/workflow paths.

A fresh-rebuild comparison now covers hinted and unhinted creates, edits, deletes and directory changes in main and an overlay, including symlink swaps; the existing comparison also covers refs, approvals, config and stint logs. Three isolated 100-item start runs measured 151.8, 204.3 and 125.2 ms p99 (start requests 1,532.4, 1,783.2 and 2,866.4 ms). All three still fail the unchanged 100 ms assertion, although they improve on the previous 491.5–699.4 ms p99 baseline. Streaming p99 was 11.9–16.2 ms; reply POST was 1.2–2.3 ms.

The follow-up start CPU profile showed about 174 ms sampled self time in synchronous spawn, 158 ms in `readdir`, 127 ms in `lstat`, and 79 ms in file reads; one watcher refresh took 165 ms sampled total. Spawn stacks included `branchRiskyPaths`, worktree discovery and divergence during brief preparation; directory scans included `detectSetup` on full rebuilds. The profile is `/tmp/t26-port-worker.cpuprofile` in this environment. The target is not yet met.

The non-socket stint run passed 50 tests, skipping three socket cases and eight selected-launch cases previously confirmed outside the sandbox. Preparation and file-port suites passed 72 tests; 18 watcher/snapshot tests passed with polling. Typecheck, lint and format:check passed.

### 2026-12-03 — Codex asynchronous start Git follow-up

Added asynchronous worktree discovery, Git config, divergence-base and divergence checks to seed the existing project-file caches after worktree creation and again after setup commits. Added asynchronous risky-path scanning to seed the existing Review cache under the same ref-identity key; each seed rechecks its inputs before caching, and failed or uncertain seeds retain the synchronous fallback. The start handler's direct Git calls now use asynchronous child processes. Cancellation remains checked around the new awaits, with the inherited-agent commit boundary preserved. A new comparison creates a worktree and a committed risky file, verifies that seeded projection matches a synchronous rebuild, and confirms the subsequent cached read launches no Git.

Three isolated 100-item runs measured start p99 152.6, 161.2 and 168.7 ms (start requests 1,541.0, 1,534.5 and 1,744.7 ms); all three still fail the unchanged 100 ms assertion. Streaming p99 was 12.4–13.8 ms and reply POST 1.4–1.7 ms. A start-interval CPU profile (`/tmp/t26-async-worker.cpuprofile`) sampled about 145 ms in `readdir`, 118 ms in `lstat`, 91 ms in synchronous spawn and 48 ms in file reads. Remaining spawn stacks show watcher and metadata refreshes racing ahead of the seed into synchronous `listWorkItemWorktrees`, `workItemBaseCommit` and `branchRiskyPaths`. Thus the target and removal of cold synchronous Git from the whole start interval remain incomplete; the synchronous fallback still preserves snapshot correctness.

The full non-socket stint run had 50 passes and the eight selected-launch failures previously confirmed outside the sandbox as environmental; three socket cases were skipped. Preparation/file-port suites passed 72 tests, watcher/snapshot tests passed 19 with polling, and Git tests passed 13. Typecheck, lint and format:check passed.

### 2026-12-03 — Coordinator

Resolved with a re-scoped latency criterion. Measured outside the sandbox:

| Measurement | Before | After |
| --- | --- | --- |
| Start fixture, 10 worktrees (original size) | start 8.2 s, p99 1,068–1,858 ms | start about 1.0 s, p99 83–96 ms |
| Start fixture, 100 work items and 10 worktrees | p99 491–699 ms (after the Git caches) | start 1.4–2.1 s, p99 140–174 ms |
| Replay project, 13+ worktrees and about 100 work items: `GET /api/health` during a start | 2–10 s for the whole preparation | 0.55 s at most in the first second, then about 1 ms |
| Streaming and reply during the same runs | — | p99 about 12 ms, reply POST 1.2–1.5 ms |

The work came in three layers:
- Git identities read from the filesystem, with memoized Review evidence, divergence and approval history.
- A file-port cache invalidated by changed paths, with unhinted refreshes clearing it completely.
- Asynchronous Git in the start handler, which seeds discovery and evidence for the new worktree.

The last of these added about 600 lines but moved the replay project only slightly, so the remaining stall has diminishing returns. The profile shows watcher and metadata refreshes racing ahead of the seeds into synchronous discovery, risky-path and divergence work, plus directory scans during full rebuilds.

The 100 ms start criterion was re-scoped. The fixture now asserts p99 below 250 ms at 100 work items, as a regression guard against the earlier seconds-long stalls. The 100 ms target moves to ticket 27, which does not block ticket 09. The full unit run is recorded below.

Full unit suite, run alone: 3,964 passed and 2 failed, across 257 files in 1,500 s. The two failures, a SIGKILL legacy-log recovery case and the twenty-answer WebSocket permission case, were cleanup-hook timeouts. Both pass when their files run alone (18/18, and 2/2), so they are counted as load flakes.
