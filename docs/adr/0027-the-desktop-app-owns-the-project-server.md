<!-- SPDX-License-Identifier: Apache-2.0 -->
# The desktop app owns the project server

On first launch from Finder, Stintwork asks the developer to choose a project folder. On later launches it reopens the last project. The last project's path is a preference local to this Mac. Work items and their history still belong to the project.

**Open Project…** opens the chosen project in a new window with its own server and makes it the last project. The current project stays open and its active stints keep running.

Closing a project window leaves its server and active stints running. Reopening that window reconnects to the same server. **Quit Stintwork** shuts down all the app's project servers. When a project next opens, its server applies the existing recovery rules to unfinished stints. [ADR 0012](0012-resume-unfinished-stints-after-server-restart.md)

The macOS app bundles the runtime needed to start the server and open the board. Only when the developer starts a stint that needs adapter preparation does the app need to find their installed npm, including when launched from Finder. Agents use the developer's own logins. The desktop app and `npx stintwork` share the existing server and web UI. [ADR 0011](0011-prepare-pinned-agent-adapters-on-first-use.md) · [ADR 0024](0024-stintwork-is-a-desktop-app.md)

For M21, a locally built Apple Silicon `.app` is sufficient. To verify it, double-click the app, open Stintwork's main checkout, and start a real stint from the desktop UI with the developer's signed-in Codex. Verify the handoff and the checkpoint on the work item's branch. The public macOS build belongs to M25.

M21 includes the root `THIRD_PARTY_NOTICES.md` in both the desktop app and the npm package. The licence check must also recognise the required header on adapted files. [ADR 0026](0026-adapting-t3-code-source.md)
