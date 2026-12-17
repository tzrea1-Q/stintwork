# 25 — Approve a stage in seconds

Status: ready-for-agent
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

- [ ] A measurement harness reproduces the cost before any change: a fixture project at the walkthrough's scale (about 30 work items, 10 worktrees, 35 stint logs of realistic size, two memory proposals on the approved stage) and a test that runs the close-stage approval through the server's public routes, recording wall time, the number of full snapshot rebuilds and the time spent in them. Record the before numbers in this ticket.
- [ ] Approving a stage with two memory proposals at that scale completes the server's part (from the close-stage request until the gate commit and the next start is recorded) in under 5 s on the maintainer's machine class, and the measured snapshot rebuilds per approval are bounded and do not grow with the number of memory proposals. Record the after numbers.
- [ ] The conversation keeps showing accurate close-stage progress while this runs, and the server answers other requests during it (no single synchronous stretch over 250 ms on the harness).
- [ ] Existing close-stage, memory proposal, gate and next-start tests keep passing unchanged in meaning.
