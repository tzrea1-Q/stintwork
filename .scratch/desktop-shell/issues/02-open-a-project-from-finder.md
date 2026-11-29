# 02 — Open a project from Finder

Status: resolved
Blocked by: 01

## What to build

On Apple Silicon, a developer can double-click a locally built Stintwork app, choose a Git project and see its live board. The app uses the existing project server and web UI that ship with the CLI. [ADR 0024](../../../docs/adr/0024-stintwork-is-a-desktop-app.md) · [Desktop shell spec](../spec.md)

## Acceptance criteria

- [x] Build a macOS arm64 `.app` locally with an exactly pinned Electron version. Bundle the runtime, built UI, workflows and adapter profiles. Inspect the app and compare its `THIRD_PARTY_NOTICES.md` byte for byte with the root file shipped in ticket 01.
- [ ] Double-click the app with no saved project, no separately installed Node or npm on the launch path, and an empty adapter cache. The folder chooser accepts a Git checkout and the board shows its work items. Opening the board triggers no adapter download. Selecting a folder outside Git lets the developer choose again.
- [ ] The main process starts the shared server for the selected Git root. The window loads the UI over loopback HTTP. Edit a fixture ticket and observe its change over the same-origin WebSocket. Filesystem and process access stay in the server or main process.
- [x] Use Stintwork's name, copy and Variant D visual identity. If adapting upstream source, apply the complete ADR 0026 header to each adapted file and list its upstream path and pinned commit in the implementing ticket's comments. Keep the reference checkout outside tracked source.

## Comments

**Codex, 2026-11-29:** Built an ad-hoc-signed Apple Silicon Stintwork app with a native project chooser, shared CLI/server startup, bundled project server and UI, and app inspection script. No T3 Code files were adapted. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, and `pnpm desktop:build` passed; the desktop chooser tests passed. The requested test command ran the entire suite, encountered sandbox `listen EPERM` on 127.0.0.1, and was interrupted after output stalled; the focused CLI/desktop run had 13 passing tests and one port test blocked by the same restriction. `pnpm desktop:check` verified arm64, Electron version, notices and listed resources, then hit `listen EPERM` starting the bundled server. `pnpm smoke:package` packed and checked the tarball but installation failed: default npm cache was unwritable and, with a temporary cache, the registry lookup failed with `ENOTFOUND`. Re-run these checks outside the sandbox. The inspection fixture follows the existing server test fixture; that helper is local to its test file and cannot be imported without running the test module. Finder double-click, choosing a Git project, retrying a non-Git folder, and observing a live ticket update in the window require a real Finder launch.

**Coordinator, 2026-11-29:** Reran the sandbox-blocked checks on the maintainer's Mac. `pnpm desktop:check` passed: arm64, Electron 44.10.1, notices byte-identical to the root file, web/workflows/adapter profiles present, no `node_modules`, and the bundled server, started with the app's own Electron binary, served `/` and `/api/project`, pushed a fixture ticket edit over `/api/live`, prepared no adapter and exited cleanly on SIGTERM. `pnpm exec vitest run packages/cli packages/desktop`: 14 of 14 passed. `pnpm smoke:package` passed against registry.npmjs.org. `pnpm typecheck`, `pnpm lint`, `pnpm format:check` passed. Launching the app through LaunchServices (`open -n`, Finder's environment) started it and put an 880×448 window on screen, consistent with the folder chooser; this session cannot click native dialogs or capture the screen, so choosing a folder, the non-Git retry and the live board inside the window were not exercised here. Ticket 03's saved last project lets the coordinator load the board window without the chooser and inspect it over Chromium remote debugging; the Finder click-through itself is part of the maintainer's check in ticket 06. Resolved on that basis, with criteria 2 and 3 left unticked until then.
