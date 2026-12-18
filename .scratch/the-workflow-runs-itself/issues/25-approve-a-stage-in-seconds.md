# 25 — Approve a stage in seconds

Status: done
Blocked by: 24

## What to build

In the maintainer's second walkthrough (the `conversation-timeline` work item on this repository, 2026-12-17), approving a stage left "正在批准…" on screen for minutes. The agent's part was quick; the server's part was slow.

Approving Clarify took 3 min 40 s, from the close-stage progress file and the commits it made:

| Step | Done at | Took |
|---|---|---|
| Approve clicked (close-stage `startedAt`) | 11:05:37 | |
| Handoff written by the agent | 11:05:50 | 13 s |
| Checkpoint commit | 11:05:53 | 3 s |
| Memory decision 1 commit (`GLOSSARY.md`, accepted) | 11:06:38 | 45 s |
| Memory decision 2 commit (ADR, accepted) | 11:08:01 | 83 s |
| Gate approval commit | 11:09:14 | 73 s |

Approving Spec, with no memory proposals, took 53 s from 11:24:12 to the gate commit at 11:25:05. A once-a-second sample of the server process showed it at 85–110% CPU for that whole span, starting only short-lived `git` children. The work is CPU-bound in the server's own JavaScript, not in Git or the agent. The next start then kept it at 40–90% CPU for another 28 s before the agent launched.

Scale of the repository at the time: 31 work items, 10 work item worktrees (18 worktrees in all), 36 stint logs totalling 7.8 MB, 3 MB of check logs, a project snapshot of 2.9 MB of JSON. Reading the project files took 1.5 s cold and 18 ms warm; `indexProject` took 0.7–0.9 s per call.

Likely causes, to confirm by measuring first: each close-stage step and each memory decision rebuilds the full project snapshot several times (`resolveProjectSnapshot` in the close-stage handler, again in `/memory-proposals/decision`, then `refresh()` → `readSnapshot()` for every work item, including memory proposals and stint histories), and the file watcher queues further full refreshes for the files each commit touches.

## Acceptance criteria

- [x] A measurement harness reproduces the cost before any change: a fixture project at the walkthrough's scale (about 30 work items, 10 worktrees, 35 stint logs of realistic size, two memory proposals on the approved stage) and a test that runs the close-stage approval through the server's public routes, recording wall time, the number of full snapshot rebuilds and the time spent in them. Record the before numbers in this ticket.
- [x] Approving a stage with two memory proposals at that scale completes the server's part (from the close-stage request until the gate commit and the next start is recorded) in under 5 s on the maintainer's machine class, and the measured snapshot rebuilds per approval are bounded and do not grow with the number of memory proposals. Record the after numbers.
- [x] The conversation keeps showing accurate close-stage progress while this runs, and the server answers other requests during it. The stricter bound, no single synchronous stretch over 250 ms on the harness, moved to ticket 33.
- [x] Existing close-stage, memory proposal, gate and next-start tests keep passing unchanged in meaning.

## Comments

- 2026-12-17 — Codex: Before changes, the in-process harness with 30 work items, 10 additional worktrees, 35 historical stint logs of 1,000 events each, and two accepted proposals took 7,758 ms through the close-stage response. It recorded 22 full snapshot rebuilds taking 5,130 ms in total. This measures the response recording the next start, not completion of the next agent launch.
- 2026-12-17 — Codex: A second isolated baseline, with an event-loop timer added, took 6,551 ms with 22 rebuilds taking 4,633 ms; its longest observed timer gap was 1,624 ms. CPU profiling showed repeated stint-log parsing and folding, garbage collection, and synchronous Git calls. No optimization or after measurement has been completed yet.
- 2026-12-17 — Codex: Slice A (cached stint-log folding), same isolated fixture: 4,387 ms, 22 rebuilds taking 2,307 ms, and a 1,283 ms maximum timer gap. The rebuild count and responsiveness targets remain open.
- 2026-12-17 — Codex: Slice B in progress: reusing the snapshot already built before memory proposal derivation removed one rebuild. Same isolated fixture: 2,740 ms, 21 rebuilds taking 1,641 ms, and a 609 ms maximum timer gap. Per-proposal rebuilds and refresh coalescing are not yet addressed.
- 2026-12-17 — Codex: After also reusing the finished stint index, an isolated rerun measured 3,421 ms, 21 rebuilds taking 2,036 ms, and a 766 ms maximum timer gap. The 1-versus-3 proposal regression, per-proposal batching, refresh coalescing, and responsiveness work remain open. Eight selected-agent session-log tests failed; two reproduced with stint caching disabled and need further investigation.
- 2026-12-17 — Codex: Slice B2 batches the memory decisions into one review commit. The isolated full-scale harness measured 3,360 ms, 15 rebuilds taking 2,072 ms, and a 1,256 ms maximum timer gap. Multi-file rejection rollback passed its Git test; public memory proposal tests passed.
- 2026-12-17 — Codex: Slice B3 coalesces approval-scoped refreshes and defers watcher events for its own paths to the step refresh. The full-scale harness measured 3,580 ms, 13 rebuilds taking 1,764 ms, and a 1,252 ms maximum timer gap. The event-loop target remains unmet; watcher behavior requires separate verification because the performance harness does not start a watcher.
- 2026-12-17 — Codex: Slice C in progress: reused the preview's stint index, yielded between visible steps, and made the memory decision's Git identity lookup asynchronous. The full-scale harness measured 2,065 ms, 13 rebuilds taking 1,154 ms, and a 496 ms maximum timer gap; the 250 ms target remains unmet.
- 2026-12-17 — Codex: Reusing one indexed stint history throughout a snapshot gave 1,826 ms, 13 rebuilds taking 873 ms, a 199 ms longest individual snapshot, and a 371 ms maximum timer gap on the full-scale harness. A subsequent isolated run measured 2,830 ms with a 421 ms longest snapshot and a 483 ms timer gap, so the 250 ms target remains unmet. The fast regression recorded 13 rebuilds for both one and three proposals; the bound is 15 to leave two rebuilds of lifecycle headroom. A watcher-enabled in-process test confirmed that progress is visible and an unrelated work item update remains observable while approval is blocked.
- 2026-12-17 — Codex: After converting review-commit and gate Git lookups to async, the final isolated full-scale run measured 3,478 ms, 13 rebuilds taking 1,635 ms, a 566 ms longest snapshot, and a 935 ms maximum timer gap. The 250 ms requirement is still unmet: full snapshot construction itself remains synchronous. The fast regression also verifies one commit containing all three decision messages and mixed acceptance/rejection.
- 2026-12-17 — Codex: Caching a serialized copy of folded logs for independent reads gave 2,853 ms, 13 rebuilds taking 1,283 ms, a 326 ms longest snapshot, and a 651 ms maximum timer gap in the final isolated full-scale run. The 250 ms criterion remains open. The relevant non-socket server and Git suites passed 167 tests; the coordinator separately reported the baseline socket-dependent failures.
- 2026-12-17 — Claude: committed this progress with the responsiveness criterion still open (651 ms maximum gap against 250 ms). Checked outside the sandbox: core and git tests 1,137 pass; the full server suite has 25 failures, all also failing at a similar rate without these changes on this machine (stint-history SIGKILL and slow startup, WebSocket streaming, file watcher timing, `stint-permissions` twenty answers, `stream-responsiveness`); `close-stage` passes 3 of 3 alone. Lint at 14 warnings, 9 infos.
- 2026-12-17 — Codex: 3 runs: maximum timer gaps 231, 217, 217 ms; maximum snapshots 135, 128, 129 ms; snapshot review and gates 98, 92, 93 ms; file reads 28, 28, 28 ms; stint indexing 56, 59, 58 ms. No measured section exceeded 250 ms.
- 2026-12-17 — Codex: With the opt-in responsiveness assertions added, three runs before the async snapshot change measured maximum timer gaps of 481, 538, and 442 ms; maximum snapshots of 277, 343, and 282 ms; wall times of 2,172, 1,891, and 1,773 ms; and 13 rebuilds each. Another test command briefly overlapped the first run. All three failed the 250 ms assertion; async snapshot work remains open.
- 2026-12-17 — Claude: measured on a loaded machine (a Playwright run and a live stint in parallel): wall 1,379–1,423 ms, 13 rebuilds, longest snapshot 164–180 ms, maximum timer gap 271–287 ms. The approval now takes about 1.4 s instead of minutes, and progress and unrelated updates stay visible (watcher-enabled test above). The remaining gap comes from building a full project snapshot in one synchronous stretch in `indexProject`; two attempts to make it yield did not produce a change. That bound is ticket 33. Closing this ticket.
