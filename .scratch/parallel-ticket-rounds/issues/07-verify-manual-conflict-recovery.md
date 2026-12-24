# 07 — Pause on a ticket merge conflict and verify manual recovery

Status: resolved
Blocked by: 04

## What to build

Show exactly which merge needs attention and let the developer complete it manually without losing the order of other results.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Record the ticket, both branches and original commit IDs. Show conflicting paths, progress and recovery choices. Pause starts and further merges for this work item. Let already running agents finish and checkpoint on their own branches. Preserve their merge order.
- [x] After manual resolution require a completed merge, both original commits reachable on the work item branch, a clean work item worktree and the ticket resolved there. Explain each unmet condition and preserve the work while waiting.
- [x] Force competing edits to one line in real Git while peers run. Show an unfinished merge, a missing parent, a dirty tree and an unresolved ticket each prevent continuation. Demonstrate verified manual recovery resumes only remaining authorized work in order. Keep Review and Ship conflict handling unchanged.

## Comments

### 2026-12-21 · Implementation and verification

Local Implement records the original work item commit, target branch and ticket checkpoint against the finished ticket stint. The conversation shows the source and target, both commit IDs, conflicting paths, worktree and current blocker alongside ticket progress. Peer requests remain reachable. The server checks the manual resolution every two seconds while the conflict is open and on request. Concurrent checks share one verification. The server leaves the developer’s files and merge in place while waiting.

Verification requires a finished Git merge, both recorded commits reachable on the expected branch, a clean work item worktree and the ticket resolved there. The existing per-work-item Git queue resumes pending results by completion time and ticket number. New starts use the recorded authorization. Agent resolution belongs to ticket 08 and restart reconciliation to ticket 09.

- Real Git and controlled fake ACP agents made competing edits to one line in shared.txt. Ticket 06 checkpointed during the pause. Three peer results waited and 10 could not start. Staging the conflict, dropping either parent with the same resolved tree, leaving an untracked file or a tracked edit, and reopening the ticket each kept the sequence paused with a specific reason.
- Committing the resolution resumed the frozen round without another request. Ticket 10 filled the fifth place and newly eligible 07 stayed outside the round. Ticket 05 finished during the first queued merge. The test verified the exact parent order for all four peers, preserved the manual edit and developer file, and checked that main stayed unchanged. Concurrent verification requests credited one merge. All-ticket scope released 02 from the verified tip and single-ticket scope stopped after 01.
- An existing test assumed that a dirty previous ticket worktree permitted retry. Reproduced the failure on 5bbc095. The test now verifies refusal of both conflict verification and unsafe retry there, then checks the separate retry worktree and preserved edit after the developer saves the change.
- The initial targeted Vitest run passed 534 of 535 cases, including Review conflict resolution, Ship, stage closing, authorization and GitHub sequencing. The only failure was the retry assumption above. The final focused run passed all 455 cases in 17 core, Git, server and web files, including the corrected test and the additional concurrent completion. After the status edit, all 44 work item and ticket parsing tests passed again. Counts overlap. The full suite was not run.
- All 40 Playwright ticket sequence and stint cases passed in local Chrome. Checked keyboard focus, verification, switching back to peer requests and long paths at 1440, 1024, 768, 390 and 360 CSS px in English and Simplified Chinese, including both colour schemes at 1440 and 390. Reviewed conflict screenshots at 1440 and 390 in both languages. Screenshots in `packages/web/coverage/ticket-07/` and build output remain ignored.
- Core, Git and web builds, typecheck, lint, changed-file Biome formatting and Git diff checks passed. Lint reported 16 warnings and 7 infos, with none on changed files. Vite warned about chunk size and the web tests logged the existing React ref warning.
