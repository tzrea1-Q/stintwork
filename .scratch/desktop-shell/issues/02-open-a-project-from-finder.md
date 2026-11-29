# 02 — Open a project from Finder

Status: ready-for-agent
Blocked by: 01

## What to build

On Apple Silicon, a developer can double-click a locally built Stintwork app, choose a Git project and see its live board. The app uses the existing project server and web UI that ship with the CLI. [ADR 0024](../../../docs/adr/0024-stintwork-is-a-desktop-app.md) · [Desktop shell spec](../spec.md)

## Acceptance criteria

- [ ] Build a macOS arm64 `.app` locally with an exactly pinned Electron version. Bundle the runtime, built UI, workflows and adapter profiles. Inspect the app and compare its `THIRD_PARTY_NOTICES.md` byte for byte with the root file shipped in ticket 01.
- [ ] Double-click the app with no saved project, no separately installed Node or npm on the launch path, and an empty adapter cache. The folder chooser accepts a Git checkout and the board shows its work items. Opening the board triggers no adapter download. Selecting a folder outside Git lets the developer choose again.
- [ ] The main process starts the shared server for the selected Git root. The window loads the UI over loopback HTTP. Edit a fixture ticket and observe its change over the same-origin WebSocket. Filesystem and process access stay in the server or main process.
- [ ] Use Stintwork's name, copy and Variant D visual identity. If adapting upstream source, apply the complete ADR 0026 header to each adapted file and list its upstream path and pinned commit in the implementing ticket's comments. Keep the reference checkout outside tracked source.
