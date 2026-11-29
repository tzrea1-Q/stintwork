# 05 — Prepare an agent and start a stint from Finder

Status: ready-for-agent
Blocked by: 02

## What to build

Let a developer who launches Stintwork from Finder start a stint with their signed-in agent, even when Finder's launch path omits their npm installation. Use the existing ACP preparation and login flows. [ADR 0003](../../../docs/adr/0003-use-the-developers-own-agents-and-logins.md) · [ADR 0011](../../../docs/adr/0011-prepare-pinned-agent-adapters-on-first-use.md)

## Acceptance criteria

- [ ] From a Finder launch with a cold adapter cache and the developer's npm installed outside the launch path, open the board and refresh availability. Neither action prepares an agent. Explicitly start a stint requiring preparation and verify the app finds that npm, prepares the selected pinned adapter and streams stint output.
- [ ] With preparation required and npm unavailable, starting the stint explains what the developer needs to install or configure before retrying. The project's board stays usable.
- [ ] When a required tool or agent login is missing, the desktop UI identifies the tool or sign-in command. The developer signs in through their agent. Stintwork never reads, stores or proxies credentials.
