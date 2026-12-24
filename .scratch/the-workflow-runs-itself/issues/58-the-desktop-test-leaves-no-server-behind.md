# 58 — The desktop test leaves no server behind

Status: resolved
Blocked by: none

## What to build

`packages/desktop/e2e/desktop.e2e.mjs` kills an Electron process to test recovery. After a passing run on 2026-12-23, its server for the `reconnect-a` fixture kept running and held port 4317. The developer's own app then had to use port 4318.

## Acceptance criteria

- [x] After the test ends, whether it passes, fails or is interrupted, no process that it started is running.
- [x] The test does not use the default port of the developer's app.
- [x] The test fails if a process that it started is still alive at the end.

## Implementation note

ADR 0027 assigns project-server lifetime to the desktop app. The app now opens an IPC channel to each server, and the server closes when that channel disconnects. The e2e server records its PID and uses a test-only preferred port.

## Comments

- Verified on macOS on 2026-12-24: `processes.test.mjs` passed 2 of 2 (a leftover process fails the test, and a stopped run leaves none), and `desktop:build`, `desktop:check` and `desktop:e2e` passed. No Stintwork server was running afterwards.
