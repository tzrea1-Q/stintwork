# 42 — A shipped work item reads as done

Status: done
Blocked by: 41

## What to build

The maintainer shipped `conversation-timeline` with **Merge locally** (2026-12-21) and its conversation then ended in what looked like failed checks: "Latest checks, 0 of 5 passing", each check "Passed" and "Stale", with a full commit hash and a duration such as `1426939 ms`. Nothing had failed. All five passed before Review was approved. Shipping removes the worktree, so the snapshot compares that evidence with the merge commit on main, where the diff is everything else main contains, and calls it stale.

Evidence that let a work item ship cannot expire afterwards. Staleness is a question for the next decision, and a shipped work item has none.

The same page also shows "Ticket count missing" for the Tickets and Implement stages, because their gates were approved before approvals recorded ticket counts. It reads like damage, and there is nothing to do about it.

## Acceptance criteria

- [x] Evidence of a merged work item is never stale: `evidenceStale` in `packages/core/src/review-evidence.ts` answers this in one place, so checks, review reports, findings and pull request checks agree. Gates and shipping keep refusing merged work items as they do now.
- [x] For a merged work item the conversation's checks are one folded line, titled "Checks when shipped" / `交付时的检查`, with the count of recorded results that passed ("5 of 5 passing"). Opening it shows the rows. A check that failed or was never run still says so, and the line is not green then.
- [x] A merged work item's check rows show neither "Current" nor "Stale".
- [x] Before shipping, checks look and behave as they do today.
- [x] Check durations read as `23m 47s` or `790 ms` in the developer's language, using the existing duration formatter, and commits are short hashes with the full hash in the title, here and in the check history.
- [x] A stage approved without recorded ticket counts shows its number of stints, as other stages do. Only a count that is present but unreadable says it is missing.
- [x] Unit tests for each point, including a merged work item whose changed paths are unknown, and a browser test of a shipped conversation at 1440 and 390 px in both languages.

## Comments

2026-12-20 Codex: Core review-evidence, ChecksPanel and Conversation unit suites: 123 tests passed. Repository typecheck and Biome on changed source and spec files passed.
Browser spec added; browser execution, screenshots, layout and coordinator review remain unverified as requested. Other unchecked criteria need their full acceptance evidence.

2026-12-21 Claude: Ran 636 browser cases, including `shipped-conversation.spec.ts`, and 164 ship, gate and check server tests; all pass. Rendered the real shipped `conversation-timeline` read-only with this build: its stages read "1 stint" and "12 stints", and its checks fold to "5 of 5 passing". Added the missing test for approvals without ticket counts, and left out the count when no checks are configured.
