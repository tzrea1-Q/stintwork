<!-- SPDX-License-Identifier: Apache-2.0 -->
# Desktop shell

Status: ready-for-agent

Milestone: [M21 · Desktop shell](../../docs/plan.md#m21--desktop-shell--m)

## Problem Statement

Today a developer opens a terminal in a Git checkout and runs `npx stintwork` to see its board. From Finder they need a way to choose a project, run a stint and open another project while the first stint continues.

## Solution

Ship a locally buildable Stintwork app for Apple Silicon Macs. Double-clicking it in Finder opens the existing web UI in a desktop window. On first launch the developer chooses a project folder. On later launches Stintwork reopens the last project. **Open Project…** opens a different project alongside the first. Developers and CI can still launch the same workbench with `npx stintwork`. [ADR 0024](../../docs/adr/0024-stintwork-is-a-desktop-app.md) · [ADR 0027](../../docs/adr/0027-the-desktop-app-owns-the-project-server.md)

## User Stories

1. As a developer, I want to choose my checkout from Finder, so I can see its work items without starting a server myself.
2. As a returning developer, I want Stintwork to remember my last project on this Mac, so I can get back to its board with a double-click.
3. As a developer with a running stint, I want to open a second project in its own window, so I can work there while following the first stint.
4. As a developer, I want to close and reopen a project window, so I can put the board away and return to the same stint.
5. As a developer, I want quitting the app to shut down its servers, so I can leave Stintwork and rely on its existing recovery rules when I return.
6. As a developer signed in to Codex, I want to start a stint from the desktop UI and see its handoff and checkpoint, so I can continue the work on its branch.
7. As a CLI user, I want the npm package to work independently of Electron, so I can open the board in my browser or run it headlessly in CI.

## Implementation Decisions

- Pin Electron to an exact version. Its main process starts the existing Node project server for the selected Git root. Load the bundled web UI from that server over loopback HTTP and use its same-origin WebSocket for live updates. Keep filesystem and process access on the server or in the main process.
- Remember the successfully opened project path as a preference local to this Mac. If the remembered folder is unavailable or the selection is outside a Git project, let the developer choose again. Cancelling the chooser leaves any open project and the saved choice intact. Work item files, stint logs and checkpoints retain their existing locations.
- Each open project has its own server. Reopening a closed window for a project reconnects to its running server, including after the last window closes. **Quit Stintwork** shuts down every app-owned server through its existing shutdown path. When a project next opens, its server applies the existing recovery rules to unfinished stints. [ADR 0012](../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)
- Bundle the runtime, built UI, workflows and adapter profiles needed by the shared server. Opening the board requires no separately installed Node or npm and triggers no adapter download. When a stint needs preparation, the Finder-launched app must discover the developer's installed npm. An unavailable tool or login yields an actionable message and leaves the board usable. Agents use the developer's own login and the existing ACP preparation flow. [ADR 0003](../../docs/adr/0003-use-the-developers-own-agents-and-logins.md) · [ADR 0011](../../docs/adr/0011-prepare-pinned-agent-adapters-on-first-use.md)
- Include the root `THIRD_PARTY_NOTICES.md` with the full upstream MIT text and copyright notice in both the app and the npm tarball. Original package source keeps its Apache-2.0 header. For copied or closely adapted files, the checker accepts the complete header specified below. Ticket comments identify the upstream files used. Keep the reference checkout outside tracked source and use Stintwork's own name, copy and visual identity. [ADR 0026](../../docs/adr/0026-adapting-t3-code-source.md) · [Pinned reference](../../docs/research/2026-11-28-t3-code.md)

  ```text
  SPDX-License-Identifier: Apache-2.0 AND MIT
  SPDX-FileCopyrightText: 2026 T3 Tools Inc.
  Adapted from pingdotgg/t3code <path> @ <sha>
  ```

## Testing Decisions

| Acceptance check | Observable result |
| --- | --- |
| **M21 exit on a real Mac** | Double-click the locally built Apple Silicon `.app` in Finder. Choose Stintwork's **main checkout** and start a real stint with the developer's signed-in Codex. While it runs, use **Open Project…** to open a second Git project. Its own board appears in a new window. In the first window, observe further output from the same stint and its parsed handoff. Verify the checkpoint commit on the work item's branch. Record the work item, stint and commit so the result can be checked. |
| **Window and app lifetime** | With two fixture projects and the existing fake ACP agent, close a window during a stint and reopen that project. The same server and stint continue. Repeat with the last window closed. Quit with an eligible unfinished stint, verify both project servers stop, then relaunch. The last project's board reopens and recovery follows ADR 0012 when the affected project opens. |
| **Finder startup and tool discovery** | With no saved project and no system Node or npm on the launch path, the chooser opens and a valid project loads its board. Cancel, select an invalid folder and try a missing last project to check retry and preference handling. Exercise adapter preparation from Finder with the developer's npm installed, and check the missing-npm message with preparation required. |
| **CLI and distribution** | Extend the existing packed-tarball smoke test. The installed CLI opens the current Git project in the browser by default, prints a usable URL with `--no-open`, and serves the board without Electron. Inspect the built `.app` and the packed tarball for the same complete notices file. |
| **Source attribution** | Run the licence checker on source samples. Accept the ordinary Apache-2.0 header and the complete adapted header with an actual upstream path and pinned commit. Reject missing headers and adapted headers missing the copyright, upstream path or revision. |

## Out of Scope

Public macOS distribution, release signing, notarization and updates belong to release work. Intel Mac, Windows and Linux desktop builds are outside M21. The conversation UI, workflow orchestration and sidebar belong to M22–M24. The terminal fallback remains later work. [Milestone plan](../../docs/plan.md#v04)
