# 01 — Ship source notices with the browser CLI

Status: resolved
Blocked by: none

## What to build

Give the desktop app and the CLI one source for third-party notices. Ship it in the npm package first, and use the existing packed-tarball smoke test to protect both ways developers launch the board. [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md)

## Acceptance criteria

- [x] Root `THIRD_PARTY_NOTICES.md` reproduces the full upstream MIT licence and copyright notice from the [pinned reference](../../../docs/research/2026-11-28-t3-code.md). Inspect the packed tarball and verify its copy matches the root file byte for byte.
- [x] Run the licence checker against source samples. It accepts the ordinary Apache-2.0 header and an adapted header beginning with all three lines required by ADR 0026, including an actual upstream path and pinned commit. It rejects a missing header and adapted examples with the copyright, path or revision individually omitted.
- [x] Install the tarball outside the monorepo. From a fixture Git checkout, the default launch sends that project's board URL to the browser opener. With `--no-open`, the CLI prints a usable URL and leaves the browser closed. Both URLs serve the fixture's board without Electron installed.

## Comments

**Codex, 2026-11-29.** Copied the 1,070 bytes of MIT text from the pinned `LICENSE` into the root notices and verified them against the Git object. The implementation is original. The checker fixtures reference two files from that revision, including an HTML filename with a space. [Upstream licence](https://github.com/pingdotgg/t3code/blob/f98130d9b5518d36d789b0c718ba7e96a55c4397/LICENSE)

- `pnpm smoke:package` built the release tarball and matched its notices against the root file byte for byte. npm installed it outside the monorepo without Electron. Both launches served the fixture's `smoke` branch and built web assets. The default launch sent the board URL to the test browser opener. The opener recorded no call with `--no-open`. An earlier offline install stopped because the pnpm store lacked the ACP SDK tarball.
- All 32 licence-header and package-manifest tests passed, including the incomplete attribution samples. The installed-dependency scan test passed. The licence checker passed on 501 package source files.
- Formatting and typechecking passed. Lint exited successfully with 13 warnings and 8 informational diagnostics.
- The full suite passed 3,659 of 3,661 tests. The Claude adapter cold/warm launch test passed on a single-worker rerun. The server test for discovering project directories created after startup timed out after 10 seconds on both this branch and the unmodified starting commit `2f80ece`. It also timed out with the fixture under `/private/tmp`.
