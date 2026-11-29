# 03 — Open a second project and remember it on this Mac

Status: resolved
Blocked by: 02

## What to build

Use **Open Project…** to open a second project alongside the first. The last project successfully opened becomes the one Stintwork reopens from Finder. [ADR 0027](../../../docs/adr/0027-the-desktop-app-owns-the-project-server.md)

## Acceptance criteria

- [x] Start a stint with the existing fake ACP agent in fixture project A. Open fixture project B with **Open Project…**. Its board appears in a new window served by its own server. A's window stays open and shows further output from the same stint. Each board shows its own project's work items.
- [x] After opening B, quit and relaunch from Finder. B's board reopens without a chooser. The last project's path is saved locally to this Mac. Work item files, stint logs and checkpoint commits stay in their existing project or worktree locations.
- [x] Cancel the chooser while a project is open and after selecting a folder outside Git. Existing windows and the last successful choice are preserved. If the saved folder has moved or disappeared at launch, the chooser offers another project. Cancelling preserves the saved choice, and successfully opening a replacement updates it.

## Comments

**Codex, 2026-11-29:** Implemented per-Git-root servers and windows, the Open Project menu, validated last-project preferences, bundled-runtime lookup, and the unpackaged test-server seam. Added preference unit tests and a Playwright Electron harness covering chooser retry, live board updates, side-by-side fake-agent stints, relaunch and cancellation. `pnpm typecheck`, `pnpm lint` (14 warnings and 8 infos), `pnpm format:check`, `pnpm desktop:build`, and `pnpm exec vitest run packages/desktop` (4 tests) passed. `pnpm exec vitest run packages/desktop packages/cli` had 15 passing tests and one existing port test blocked by `listen EPERM 127.0.0.1:4317`. `pnpm desktop:check` reached bundled-server startup and hit the same `listen EPERM`; `pnpm desktop:e2e` bundled its test server but Playwright reported `Process failed to launch!` when launching Electron (debug output also reported `kill EPERM`). No upstream files adapted. Coordinator: rerun `pnpm exec vitest run packages/desktop packages/cli`, `pnpm desktop:check`, and `pnpm desktop:e2e` outside the sandbox and report any failures; the Electron scenarios have not been observed here.

**Coordinator, 2026-11-29:** Ran outside the sandbox after `pnpm desktop:build`: `pnpm desktop:e2e` passed all four scenarios twice (ticket 02 first launch; side by side with a slow fake ACP stint in A, B opened through **Open Project…** on its own port, A's same stint ID kept producing output and its log is under A's `.stintwork/local/stints/`; relaunch reopened B with zero chooser calls; cancelling **Open Project…**, and a non-Git folder followed by cancel, left windows and `preferences.json` unchanged; a missing saved project showed the chooser, cancel quit with the preference intact, and opening A replaced it). `pnpm desktop:check`, `pnpm exec vitest run packages/desktop packages/cli` (16/16), `pnpm typecheck`, `pnpm lint` and `pnpm format:check` passed. Harness fixes after the first run: overview selectors (ticket count, opening the stint from **Running now**), API URLs from the saved origin, and a plain `spawn` for the launch that quits on cancel.
