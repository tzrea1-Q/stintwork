# 12 — Verify the parallel ticket walkthrough with the maintainer

Status: resolved
Blocked by: 09, 10, 11

## What to build

Make the five exit scenarios repeatable on one integrated revision. Record observed results and the maintainer’s separate verdict in this ticket’s Comments.

[Spec](../spec.md#exit-walkthrough) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Reproduce the exact ten-ticket Conversation timeline graph from the spec in a temporary local Markdown project with all tickets initially `ready-for-agent`. Use a controllable fake ACP agent, real Git repositories, worktrees and merges. Drive project server requests, snapshots, live updates and history. Control finishes through events instead of sleeps.
- [x] For the clean run use distinct edits. Verify separate stints, branches and worktrees for 01, 02, 03, 04 and 07. Hold 07’s merge, then show 09 starts from its merged tip with four peers still open. Check 05 waits for both 01 and 02 and follow every edge through 10. Verify all results and commits, safe cleanup, unchanged main and one unapproved Implement gate.
- [x] With six independent tickets hold five open including reply and permission waits. Prove a peak of five and no sixth concurrent stint. Repeat with a frozen round of six and 07 blocked by 01. Admit 06 and exclude 07. On the ten-ticket graph stop after the initial five for one round and after 07 alone for single-ticket authorization.
- [x] Fail 01 after an edit. Let 07 merge and 09 run while 05 waits. Retry explicitly and inspect the preserved work, retry brief and both blocker references for 05. Check simultaneous finishes, duplicate requests, merge order and retention of an unsafe worktree.
- [x] Force same-line conflicts with active peers. Observe the pause, queued completions, capacity limit and successful automatic recovery. Repeat with a failed attempt, inspect the stopped state and demonstrate verified manual recovery. Test dirty, missing-parent and unresolved outcomes. Restart at all four points in the spec and compare identities, requests, scope, order and history for duplicates or extra attempts.
- [x] Verify actual recipients across simultaneous requests, selection changes, queued replies, interruptions, settings and reconnects. Retain Playwright screenshots at 1440, 1024, 768 and 390 CSS px in English and Simplified Chinese with both colour schemes at 1440 and 390. Check keyboard access, visible focus, long paths and reachable recovery choices. Verify GitHub Issues stays sequential and other stages retain their gates.
- [x] Record the revision, starts and finishes, peak unfinished count, branch tips, merge order, recovery outcomes and evidence locations. Record the maintainer’s explicit acceptance or specific failures separately. Leave this ticket unresolved until the scenarios pass and the maintainer accepts the walkthrough.

## Comments

### 2026-12-21 · Walkthrough on e179ddd9a8d1292237724812be34e7fe8e8317a4

The project server ran controllable fake ACP processes in temporary local Markdown projects with real Git branches, worktrees and merges. The tests use requests, snapshots, WebSocket events and stint history. Replies, permission decisions and held merge calls control progress. The browser checks use separate conversation fixtures.

#### 1. All tickets

All ten started as `ready-for-agent`. The live stream showed **five** unfinished stints at peak and zero at the end. Starts were 01, 02, 03, 04, 07, 09, 05, 06, 08, 10. Finishes and verified merges both followed the table below. Commit IDs here belong to the temporary repository.

| Ticket | Start commit | Agent commit | Ticket checkpoint | Work item after merge |
|---|---|---|---|---|
| 07 | 6fcaa193fa | cff1128e2e | c015b249cb | c015b249cb |
| 01 | 6fcaa193fa | 74cf2f0a4f | ddbd5dc81d | f9e2bf23f6 |
| 02 | 6fcaa193fa | 4c40489b30 | ae66cfea36 | 36fecd018a |
| 05 | 36fecd018a | f09414bc4d | 80083621ab | 80083621ab |
| 04 | 6fcaa193fa | ee1141e5de | 7975442d65 | 8fe7b6d544 |
| 06 | 8fe7b6d544 | f485a962cb | e957becdc6 | e957becdc6 |
| 09 | c015b249cb | 1425da5578 | 79e362d900 | bddec6a020 |
| 08 | e957becdc6 | 051aef6e6d | 981c90d40d | eade7578f4 |
| 03 | 6fcaa193fa | 387d4df5c8 | 50291e76a3 | bad58dce35 |
| 10 | bad58dce35 | 285234db39 | c9795a2b99 | c9795a2b99 |

The first five had distinct stint IDs, worktrees and branches. While 07's checkpoint waited for merge, 09 had no stint. It started at `c015b249cb` with the same four peers still open. Even an extra status-only commit for 02 could not release 05 before both merges. Every direct blocker appeared in the brief and the start commit's ancestry. All ten result files, agent commits and checkpoints reached the work item branch. No ticket worktree or branch remained. Main stayed at `6fcaa193fa` with its tracked files unchanged. One unapproved Implement gate remained and Review did not start.

#### 2. Capacity and scope

Six independent tickets started in number order. Reply, permission, plan and interrupted waits occupied places. With five open, attempts to start 06 returned 409. Only after 01 finished did 06 join 02–05, while 01's merge was held. Finishes and merges were 01, 03, 04, 06, 05, 02. The frozen six finished and merged in order 01, 04, 03, 02, 05, 06. Newly eligible 07 stayed out. On the ten-ticket graph a round ran only 01, 02, 03, 04, 07 and finished 07 first. A single authorization ran only 07. Both left 09 eligible and stopped without closing Implement.

#### 3. Independent failure

01 failed after a commit and an edit, preserving checkpoint `a4170ee0f9`. 07 merged and 09 started while 05 waited. Three concurrent explicit retry requests returned 201, 409, 409. The retry saw the saved files and earlier progress first. After 02 and the retry merged, 05 received both handoffs and checkpoints `cf834af3b6` and `b5821d8dea`. Concurrent completions followed recorded finish order, with a separate equal-time test checking the ticket-number tie break. Recovery kept an untracked file added after a checkpoint and reported the reason.

#### 4. Conflict

Competing edits to the same line of `shared.txt` paused starts and merges. The resolver waited for a place and then occupied the fifth. In the automatic run its single attempt produced `c3898c31b0` with original parents `56b8346dd2` and `dd30dd9074`. The permission on 02 survived, 10 started and queued 03, 04, 06 merged in order.

In the failure run the server retained both branches, the path and the original tips `e0de9fa354` and `b6701726b7`. It rejected an unfinished merge, either missing parent, a dirty worktree and an unresolved ticket. After manual resolution and verification at `726942b755`, 10 started and queued 04, 03, 06, 05 merged in order through `46785cf342`. No second automatic attempt ran.

#### 5. Restart

Restart tests reopen the project server and reconstruct the crash boundaries from Git and truncated fixture logs. Five open stints kept their identities, sessions, read-only settings and frozen scope across two restarts. Only the latest process for 02 received the permission answer. A checkpoint before merge survived without another checkpoint. An unrecorded landing of 04 was credited once, followed by 01 then 03, with 05 still paused. Restart during conflict recovery reused the resolver and recognized its two-parent result. Uncertain recovery stayed blocked.

#### Conversation and regressions

- All 26 round, recovery and GitHub sequence tests and both ACP recipient tests passed. Two processes on one work item checked the delivered question, permission, plan, queued reply, interrupt, continuation, model, effort and permission mode. Stale requests were rejected. With fake GitHub Issues, independent 12 could not start alongside 11, even when the tracker showed 11 closed before its stint ended.
- All 233 focused core, Git and web tests passed across 11 files, including selection, reconnects and unsafe cleanup. All 170 Playwright cases passed. Reviewed English and Simplified Chinese screenshots at 1440 and 390 CSS px. The matrix also covers 1024 and 768, both colour schemes at 1440 and 390, and extra ticket cases at 360. Keyboard checks included visible focus on both recovery choices, activation and focus return. Long paths wrapped within the available space.
- The 32 gate and gate output tests and 28 selected stage closure and Review tests passed. Three Ship cases failed initially and one reproduced alone. The manual finding decision raced automatic fix dispatch, so the server refused approval while a start was pending. Commit `8b17b26c600ab7c6afbc4ef4a86cbb9101397146` changes only the Ship test fixture. Direct finding decisions use a Review and Ship workflow, while conflict recovery retains Implement. All 14 Ship tests passed after the correction. Five separate Review tests passed, including automatic fix, checks and re-review on the standard workflow.
- Core and web builds passed with Vite warnings. Typecheck, lint, formatting and Git diff checks passed. Lint reported 16 warnings and 7 infos. After updating the ticket, all 263 project, work item, ticket parsing and core text tests passed, including checks against this repository’s tracker. The full suite was not run.

#### Reproduction and local evidence

Run from the repository root in Bash or Zsh. The first command prints the observed order and commit IDs. Reruns create new temporary repositories and IDs.

```sh
STINTWORK_WALKTHROUGH=1 pnpm exec vitest run packages/server/src/{ticket-round,ticket-recovery,github-sequence-flow}.test.ts --reporter=verbose
pnpm exec vitest run packages/server/src/stints.test.ts -t 'simultaneous waits|independent ACP'
pnpm exec vitest run packages/core/src/{ticket-sequence,gates,project,work-items}.test.ts packages/git/src/ticket-worktree.test.ts packages/web/src/{PermissionRestoration,Recovery,useProjectSnapshot}.test.tsx packages/web/src/work-item/requests/{TicketStints.test.tsx,queue.test.ts,ConflictMergeRequest.test.tsx} --maxWorkers=2
pnpm exec vitest run packages/server/src/{gates,ship,gate-output}.test.ts --reporter=verbose
pnpm exec vitest run packages/server/src/{close-stage,review-gate}.test.ts -t 'closes a stage through public actions|preview and approval cover finished ticket stints|a conversational Review with no findings|close-stage exposes Review evidence|failed-check approval public action|an initial Review with findings|an automatic fix runs checks and one re-review|custom evidence stage handles findings|a workflow without implementation keeps findings actionable'
pnpm --filter @stintwork/core build
pnpm --filter @stintwork/web build
PLAYWRIGHT_PORT=4378 pnpm --dir packages/web exec playwright test ticket-stints.spec.ts conversation-gate.spec.ts close-stage.spec.ts ticket-sequence.spec.ts --workers=2 --output=coverage/ticket-12-replay --reporter=list
```

Local evidence is ignored by Git. `coverage/ticket-12/final/index.html` presents the walkthrough, with full hashes in `server.log`, recipient checks in `recipients.log` and the other test logs alongside. The original Ship failures are in `gates.log` and `ship-serial.log`. See `ship-isolated.log` and `automatic-review.log` for the corrected runs. The 256 screenshots are under `packages/web/coverage/ticket-12-final/`. The replay command uses a separate output directory to preserve them.

### Maintainer verdict

On 2026-12-21 the maintainer explicitly accepted the five-scenario parallel ticket walkthrough recorded in `a268ba0`, replying “同意”.
