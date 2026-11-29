<!-- SPDX-License-Identifier: Apache-2.0 -->
# Stintwork is a local web app launched with npx

Status: superseded by [ADR 0024](0024-stintwork-is-a-desktop-app.md)

`npx stintwork` in a repo starts a local server and opens the UI in the browser. We chose this over a desktop app (Tauri or Electron) because it's fastest to build and change, needs no install or signing, and matches how similar local tools (Backlog.md, Vibe Kanban) ship. The UI is written so it can be wrapped as a desktop app later if notifications or a dock icon matter.
