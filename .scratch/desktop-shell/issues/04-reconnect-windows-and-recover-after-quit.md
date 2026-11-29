# 04 — Reconnect a closed window and recover a stint after Quit

Status: ready-for-agent
Blocked by: 03

## What to build

A developer can close every project window while a stint runs, return to it, and later quit Stintwork to shut down its project servers. Use the shared server's existing shutdown and recovery paths. [ADR 0027](../../../docs/adr/0027-the-desktop-app-owns-the-project-server.md) · [ADR 0012](../../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

## Acceptance criteria

- [ ] With two fixture projects and a running fake ACP stint, close its window and reopen the project. Verify the same server still answers and the same stint ID produces further output. Repeat after closing the **last** window. Reopening starts neither a second server for that project nor a replacement stint.
- [ ] Use **Quit Stintwork** with both servers running and an eligible unfinished stint. Verify both app-owned servers stop, including one whose window is closed. The shared shutdown path suspends the unfinished stint.
- [ ] Relaunch the app and verify the last project's board reopens. When the affected project opens, observe the existing recovery flow resume the same stint and ACP session from its verified warm cache. The shared server retains its interrupted/checkpoint fallback when recovery fails.

## Comments

**Codex, 2026-11-29:** Implemented a project registry that retains servers after window closure, reconnects windows including Dock activation, removes unexpectedly exited servers, and waits for SIGTERM shutdown on Quit with a 30-second SIGKILL fallback. The desktop and test server entries exit after the shared close path. Added registry unit tests and Electron scenarios for reconnection, process counts, graceful interruption, and checkpoint persistence. The existing fake launcher does not record an Installed/Bundled executable and verified warm-cache launch and its fake ACP server does not implement session loading; consequently it cannot satisfy ADR 0012, so the new scenario checks the shared shutdown path interrupts and checkpoints the same stint, rather than asserting suspension or changing product eligibility. The coordinator observed this interruption in an external run; the revised scenario still needs a rerun. Real suspension and ADR 0012 recovery need a prepared real agent; the coordinator will verify these with a real Codex stint.

Checks: `pnpm typecheck`, `pnpm lint` (15 warnings, 8 infos), `pnpm format:check`, `pnpm desktop:build`, `pnpm exec vitest run packages/desktop` (6/6), and `git diff --check` passed. `pnpm exec vitest run packages/desktop packages/cli` had 17 passing tests and one failure because the sandbox denied `listen 127.0.0.1:4317` with `EPERM`. `pnpm desktop:e2e` failed before its first scenario: Playwright reported `Process failed to launch!`; debug output showed `kill EPERM` while attempting to stop Electron. Upstream files adapted: none. Coordinator: run `pnpm exec vitest run packages/desktop packages/cli` and `pnpm desktop:build && pnpm desktop:e2e` outside the sandbox, report failures, and verify the revised interruption and checkpoint assertions, then verify real suspension and recovery with a prepared Codex stint.

**Codex, 2026-11-29 (follow-up):** Raised the graceful quit timeout to 30 seconds and tested the default timeout and SIGKILL escalation with fake timers. The harness now captures each Electron process's stdout and stderr and prints log tails on failure. The quit scenario checks the interruption and checkpoint in the log as the app exits, verifies that commit on the work item branch, checks both server exit codes, and verifies the same interrupted stint and checkpoint after relaunch without a replacement. `pnpm exec vitest run packages/desktop` (6/6), `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` passed. Coordinator: rebuild and rerun `pnpm desktop:e2e` outside the sandbox; verify actual suspension and ADR 0012 recovery with a prepared real Codex stint.

**Coordinator, 2026-11-29:** Outside the sandbox after `pnpm desktop:build`, `pnpm desktop:e2e` passed all five scenarios in 3 of 4 consecutive runs, including close/reopen on the same port and stint, Dock activation with every window closed, both servers exiting 0 on quit, and the fake stint's interrupted checkpoint surviving relaunch with no replacement stint. The one failure was scenario 1's file watcher missing a new ticket for 30 s while a Codex run and a build were loading the machine (the same load-sensitive watcher behaviour the unit suite shows). Status stays open until a prepared real Codex stint is suspended at quit and recovered on relaunch (criterion 3).
