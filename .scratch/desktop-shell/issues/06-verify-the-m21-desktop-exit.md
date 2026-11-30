# 06 — Verify the M21 exit with a real Codex stint on macOS

Status: resolved
Blocked by: 04, 05

## What to build

Verify the finished Apple Silicon app on Stintwork's own main checkout, with a second project open while the real stint runs. Record the result in this ticket's comments so the developer can check the handoff against Git. [Desktop shell acceptance checks](../spec.md#testing-decisions)

## Acceptance criteria

- [x] Double-click the locally built `.app` in Finder, choose Stintwork's **main checkout**, and start a real stint from the desktop UI with the developer's signed-in Codex. Record the app's source commit, work item, work item branch and stint ID.
- [x] While that stint is running, use **Open Project…** to open a different Git project. Verify its own board appears in a second window. Observe new output from the original stint in the first window **after** the second project opens.
- [x] Follow the stint to its parsed handoff in the first window. Record the handoff outcome and verify the checkpoint SHA on the work item's branch corresponds to that stint.
- [x] On the same revision, run the fixture checks for window lifetime and recovery and the packed CLI smoke test. Inspect the built app and tarball for the complete root notices file. Record the results alongside the real stint evidence.

**Maintainer and coordinator, 2026-11-29:** The maintainer launched the app in Finder. It was built from `2753e5c`, which has the same code as `main` at `895c8d8`; the two differ only in M20 docs and the roadmap. The maintainer chose the main checkout `/Users/tzrea1/Develop/stintwork` and started a real Codex stint on work item `watcher-misses-new-files`, Diagnose stage, branch `stintwork/watcher-misses-new-files`, stint `2f2fc2ef-1b8b-4f17-85b1-d442d15629ae`. The stint ran 03:34–03:53 UTC with Installed Codex 0.172.0 and adapter 2.1.1. At 03:39 UTC, **Open Project…** opened `/Users/tzrea1/Develop/WiseEff` in a second window with its own server. The first stint logged 1,498 more events after that and kept streaming in the first window. It ended `finished` with a parsed handoff. Outcome: on macOS, Chokidar's default backend misses a new ticket file after its initial scan, while polling passes the focused tests; the Diagnose gate awaits approval. The checkpoint commit is `aca43b2`, named after this stint, on `stintwork/watcher-misses-new-files`. The maintainer then approved the gate (`d6fee81`). On `2753e5c`, `pnpm desktop:check` passed, `pnpm desktop:e2e` passed twice in a row, and `pnpm smoke:package` passed, including the notices check in both the app and the tarball.

Observations for later milestones:
- A Dock icon with the generic Unix-executable ("exec") image appeared while the stint ran. Its process had exited before it could be identified. Stintwork's own server and adapter processes run from inside `Stintwork.app`. Candidates are the MCP servers in the maintainer's Codex configuration, such as computer use and `node_repl`, or a command Codex ran. Identify it on the next real stint.
- The stint view lists every message, thought, tool call and update in order, so a long stint is hard to follow. This is input for M22's conversation surface.
- Ticket 05's missing-login check was not exercised on the real Mac.
