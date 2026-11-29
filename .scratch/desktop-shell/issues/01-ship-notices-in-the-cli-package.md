# 01 — Ship source notices with the browser CLI

Status: ready-for-agent
Blocked by: none

## What to build

Give the desktop app and the CLI one source for third-party notices. Ship it in the npm package first, and use the existing packed-tarball smoke test to protect both ways developers launch the board. [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md)

## Acceptance criteria

- [ ] Root `THIRD_PARTY_NOTICES.md` reproduces the full upstream MIT licence and copyright notice from the [pinned reference](../../../docs/research/2026-11-28-t3-code.md). Inspect the packed tarball and verify its copy matches the root file byte for byte.
- [ ] Run the licence checker against source samples. It accepts the ordinary Apache-2.0 header and an adapted header beginning with all three lines required by ADR 0026, including an actual upstream path and pinned commit. It rejects a missing header and adapted examples with the copyright, path or revision individually omitted.
- [ ] Install the tarball outside the monorepo. From a fixture Git checkout, the default launch sends that project's board URL to the browser opener. With `--no-open`, the CLI prints a usable URL and leaves the browser closed. Both URLs serve the fixture's board without Electron installed.
