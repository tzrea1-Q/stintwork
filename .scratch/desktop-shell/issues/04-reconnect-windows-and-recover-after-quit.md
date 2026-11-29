# 04 — Reconnect a closed window and recover a stint after Quit

Status: ready-for-agent
Blocked by: 03

## What to build

A developer can close every project window while a stint runs, return to it, and later quit Stintwork to shut down its project servers. Use the shared server's existing shutdown and recovery paths. [ADR 0027](../../../docs/adr/0027-the-desktop-app-owns-the-project-server.md) · [ADR 0012](../../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

## Acceptance criteria

- [ ] With two fixture projects and a running fake ACP stint, close its window and reopen the project. Verify the same server still answers and the same stint ID produces further output. Repeat after closing the **last** window. Reopening starts neither a second server for that project nor a replacement stint.
- [ ] Use **Quit Stintwork** with both servers running and an eligible unfinished stint. Verify both app-owned servers stop, including one whose window is closed. The shared shutdown path suspends the unfinished stint.
- [ ] Relaunch the app and verify the last project's board reopens. When the affected project opens, observe the existing recovery flow resume the same stint and ACP session from its verified warm cache. The shared server retains its interrupted/checkpoint fallback when recovery fails.
