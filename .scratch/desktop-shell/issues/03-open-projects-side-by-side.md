# 03 — Open a second project and remember it on this Mac

Status: ready-for-agent
Blocked by: 02

## What to build

Use **Open Project…** to open a second project alongside the first. The last project successfully opened becomes the one Stintwork reopens from Finder. [ADR 0027](../../../docs/adr/0027-the-desktop-app-owns-the-project-server.md)

## Acceptance criteria

- [ ] Start a stint with the existing fake ACP agent in fixture project A. Open fixture project B with **Open Project…**. Its board appears in a new window served by its own server. A's window stays open and shows further output from the same stint. Each board shows its own project's work items.
- [ ] After opening B, quit and relaunch from Finder. B's board reopens without a chooser. The last project's path is saved locally to this Mac. Work item files, stint logs and checkpoint commits stay in their existing project or worktree locations.
- [ ] Cancel the chooser while a project is open and after selecting a folder outside Git. Existing windows and the last successful choice are preserved. If the saved folder has moved or disappeared at launch, the chooser offers another project. Cancelling preserves the saved choice, and successfully opening a replacement updates it.
