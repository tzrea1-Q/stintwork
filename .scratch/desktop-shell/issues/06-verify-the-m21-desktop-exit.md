# 06 — Verify the M21 exit with a real Codex stint on macOS

Status: ready-for-agent
Blocked by: 04, 05

## What to build

Verify the finished Apple Silicon app on Stintwork's own main checkout, with a second project open while the real stint runs. Record the result in this ticket's comments so the developer can check the handoff against Git. [Desktop shell acceptance checks](../spec.md#testing-decisions)

## Acceptance criteria

- [ ] Double-click the locally built `.app` in Finder, choose Stintwork's **main checkout**, and start a real stint from the desktop UI with the developer's signed-in Codex. Record the app's source commit, work item, work item branch and stint ID.
- [ ] While that stint is running, use **Open Project…** to open a different Git project. Verify its own board appears in a second window. Observe new output from the original stint in the first window **after** the second project opens.
- [ ] Follow the stint to its parsed handoff in the first window. Record the handoff outcome and verify the checkpoint SHA on the work item's branch corresponds to that stint.
- [ ] On the same revision, run the fixture checks for window lifetime and recovery and the packed CLI smoke test. Inspect the built app and tarball for the complete root notices file. Record the results alongside the real stint evidence.
