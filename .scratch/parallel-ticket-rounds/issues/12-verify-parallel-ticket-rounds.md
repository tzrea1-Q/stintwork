# 12 — Verify the parallel ticket walkthrough with the maintainer

Status: ready-for-agent
Blocked by: 09, 10, 11

## What to build

Make the five exit scenarios repeatable on one integrated revision. Record observed results and the maintainer’s separate verdict in this ticket’s Comments.

[Spec](../spec.md#exit-walkthrough) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Reproduce the exact ten-ticket Conversation timeline graph from the spec in a temporary local Markdown project with all tickets initially `ready-for-agent`. Use a controllable fake ACP agent, real Git repositories, worktrees and merges. Drive project server requests, snapshots, live updates and history. Control finishes through events instead of sleeps.
- [ ] For the clean run use distinct edits. Verify separate stints, branches and worktrees for 01, 02, 03, 04 and 07. Hold 07’s merge, then show 09 starts from its merged tip with four peers still open. Check 05 waits for both 01 and 02 and follow every edge through 10. Verify all results and commits, safe cleanup, unchanged main and one unapproved Implement gate.
- [ ] With six independent tickets hold five open including reply and permission waits. Prove a peak of five and no sixth concurrent stint. Repeat with a frozen round of six and 07 blocked by 01. Admit 06 and exclude 07. On the ten-ticket graph stop after the initial five for one round and after 07 alone for single-ticket authorization.
- [ ] Fail 01 after an edit. Let 07 merge and 09 run while 05 waits. Retry explicitly and inspect the preserved work, retry brief and both blocker references for 05. Check simultaneous finishes, duplicate requests, merge order and retention of an unsafe worktree.
- [ ] Force same-line conflicts with active peers. Observe the pause, queued completions, capacity limit and successful automatic recovery. Repeat with a failed attempt, inspect the stopped state and demonstrate verified manual recovery. Test dirty, missing-parent and unresolved outcomes. Restart at all four points in the spec and compare identities, requests, scope, order and history for duplicates or extra attempts.
- [ ] Verify actual recipients across simultaneous requests, selection changes, queued replies, interruptions, settings and reconnects. Retain Playwright screenshots at 1440, 1024, 768 and 390 CSS px in English and Simplified Chinese with both colour schemes at 1440 and 390. Check keyboard access, visible focus, long paths and reachable recovery choices. Verify GitHub Issues stays sequential and other stages retain their gates.
- [ ] Record the revision, starts and finishes, peak unfinished count, branch tips, merge order, recovery outcomes and evidence locations. Record the maintainer’s explicit acceptance or specific failures separately. Leave this ticket unresolved until the scenarios pass and the maintainer accepts the walkthrough.
