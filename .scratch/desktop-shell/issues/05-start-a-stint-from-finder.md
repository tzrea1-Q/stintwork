# 05 — Prepare an agent and start a stint from Finder

Status: ready-for-agent
Blocked by: 02

## What to build

Let a developer who launches Stintwork from Finder start a stint with their signed-in agent, even when Finder's launch path omits their npm installation. Use the existing ACP preparation and login flows. [ADR 0003](../../../docs/adr/0003-use-the-developers-own-agents-and-logins.md) · [ADR 0011](../../../docs/adr/0011-prepare-pinned-agent-adapters-on-first-use.md)

## Acceptance criteria

- [ ] From a Finder launch with a cold adapter cache and the developer's npm installed outside the launch path, open the board and refresh availability. Neither action prepares an agent. Explicitly start a stint requiring preparation and verify the app finds that npm, prepares the selected pinned adapter and streams stint output.
- [ ] With preparation required and npm unavailable, starting the stint explains what the developer needs to install or configure before retrying. The project's board stays usable.
- [ ] When a required tool or agent login is missing, the desktop UI identifies the tool or sign-in command. The developer signs in through their agent. Stintwork never reads, stores or proxies credentials.

**Codex, 2026-11-29:** Added a bounded login-shell PATH probe with launchctl and inherited-PATH fallbacks, deduplication and injected-runner unit tests. The desktop computes it once and passes only the merged PATH to project servers. The existing `ELECTRON_RUN_AS_NODE=1` server environment is retained by npm, adapter smoke checks and launches, avoiding a separate Node selection and leaving CLI behavior unchanged. Missing npm now uses the existing localized core-message path in English and Chinese; npm output remains suppressed. Existing detection and authentication messages name native tools and sign-in commands (`codex login`, `claude auth login`, `grok login`, `agy`); credentials remain with the developer's agent.

Added a desktop scenario using a minimal Finder PATH, fixture login shell and npm entry: it checks read-only board/availability, frozen npm invocation up to an intentional offline failure, and a missing-npm response with a responsive board. It does not simulate a successful install or streaming. Upstream files adapted: none.

Checks: `pnpm typecheck` passed; `pnpm lint` passed (13 existing warnings, 8 infos); `pnpm format:check` passed; `pnpm exec vitest run packages/desktop packages/cli packages/agents` failed with 470 passed / 10 failed: one CLI test cannot bind 127.0.0.1:4317 (EPERM), and nine adapter-cache tests cannot inspect adapter processes in the sandbox. Focused login-path tests passed (2). `pnpm desktop:build` passed. `pnpm desktop:e2e` failed at Playwright Electron launch, before the first window: `Process failed to launch!` in this sandbox.

Coordinator: run the full unit command and desktop E2E outside the sandbox; verify the fixture scenario and localized missing-npm message in the UI. On a real Finder launch with a cold cache and signed-in agent, verify real npm installs the pinned adapter and stint output streams, then test missing npm and missing login/tool recovery. The fixture deliberately stops at the frozen npm invocation and does not establish those real-world acceptance results.
