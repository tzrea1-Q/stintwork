# 10 — Verify the M23 exit

Status: ready-for-agent
Blocked by: 09

## What to build

On the integrated revision, exercise the [M23 exit walkthrough](../spec.md#m23-exit-walkthrough): first the coordinator with a signed-in real agent in a scratch project, then the maintainer. The M20 baseline is 55 measured actions only through the first resolved ticket; its through-merge number is an estimate. Record evidence and actual checks in this ticket's Comments, not as an assumed pass.

## Acceptance criteria

- [ ] The coordinator creates a Feature and starts Clarify, answers its questions, approves its gates, observes the ordered ticket stints and any applicable fix/re-review, and explicitly merges locally. Record project, work item, revision, agent settings, stint IDs, checkpoint and approval commits, findings, checks, merge commit, failures and recovery.
- [ ] Count every click, keypress, typed submission and dialog choice from creation through first resolved ticket, including navigation, permissions, memory decisions and recovery, and compare with M20's 55. Separately count through local merge and identify actions beyond one per gate plus Clarify answers; do not present M20's estimated 100–150 as a measured merge baseline.
- [ ] After the coordinator's walkthrough, the maintainer repeats it and records acceptance or specific failures with the same evidence and counts. Never substitute fake ACP or a scripted run for either real-agent walkthrough.
- [ ] Run the relevant repeatable public-action and browser suites on the same revision and record actual results. The coordinator reviews changed surfaces in a real browser at 1440 and 390 px in en and zh-CN, with screenshots, as required by the [frontend guide](../../../docs/agents/frontend.md).

## Comments
