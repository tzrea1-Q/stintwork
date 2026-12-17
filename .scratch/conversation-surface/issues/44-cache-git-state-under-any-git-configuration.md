# 44 — Cache Git state under any Git configuration

Status: resolved
Blocked by: none

## What to build

The caches from ticket 26 switch themselves off under ordinary Git configurations, so the server rebuilds the project on every 150 ms metadata poll. CI on the M22 pull request failed this way on 2026-12-08: `work-item-files.test.ts` failed six tests and `stream-responsiveness.test.ts` one. Setting `XDG_CONFIG_HOME` reproduces the six on macOS, where the responsiveness fixture took 60 s to start a stint instead of 6 s.

From reading `packages/server/src/work-item-files.ts`:
- `metadataChanged()` returns true on every call when `XDG_CONFIG_HOME` or a `GIT_CONFIG*` variable is set, when a Git config file is a symbolic link, or when one contains `[include`.
- `divergenceEnvironment()` disables the divergence cache for the same reasons, and when a config file mentions `attributesfile`, `[filter` (git-lfs writes one) or `[diff`.

Track what the configuration depends on instead of giving up:
1. **Config inputs.** Read the effective config with `git config --null --list --show-origin`. The inputs are the files it names, the standard locations resolved through `XDG_CONFIG_HOME`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` and `GIT_CONFIG_NOSYSTEM` whether or not they exist, and every `include.path` and `includeIf.*.path` target, resolved relative to the file that names it and with `~` expanded, whether or not it exists or applies. When an `onbranch` condition is present, the main checkout's HEAD is also an input.
2. **Changes.** `metadataChanged()` compares file identities of those inputs and starts no process. For a symbolic link, compare both the link and its target.
3. **Divergence cache.** It stays on for those configurations and keys on the effective config and the same inputs, plus the attributes files: `core.attributesFile` or its default, and the ones already tracked. Keep the existing fallback for `GIT_INDEX_FILE`, `GIT_EXTERNAL_DIFF` and `GIT_DIFF_OPTS`.
4. **Backstop.** When the state cannot be determined (an unreadable file, or refs that cannot be read), the poll refreshes at most every 5 seconds.

## Acceptance criteria

- [x] Tests cover `XDG_CONFIG_HOME`, `GIT_CONFIG_GLOBAL`, a symlinked `~/.gitconfig`, `include`, `includeIf` and a git-lfs filter. For each, ordinary refreshes start no Git process and `metadataChanged()` stays false.
- [x] For each, editing the config file, the link's target or the included file, or creating a missing included file, is noticed once and then settles.
- [x] A test covers the 5-second backstop.
- [x] The comparison against a full rebuild still passes.
- [x] CI passes.

## Comments

2026-12-08: Tracked Git config inputs and symlink identities with a five-second unknown-state backstop. Review follow-up excludes the repository config identity from divergence keys, shares the config-read stability check between sync and async paths, and restores the Git identity fallbacks. Regression checks cover independent worktree bases and one config read for known inputs. Ran work-item-files with and without XDG_CONFIG_HOME (28 passed; five watcher tests hit EMFILE and three listener tests hit EPERM in each), git-identity, github-gates (64 passed), handoff-notes (11 passed), typecheck, lint (14 baseline warnings), and format:check. Earlier stream-responsiveness runs exceeded the 250 ms start p99 limit; not rerun in this review. Named-user (`~user`) includes fall back to unknown. CI remains unverified.

2026-12-08 — Claude: CI on the M22 pull request passes at `58eff7a`, including the seven tests that failed before. On macOS with `XDG_CONFIG_HOME` set and a git-lfs filter, `work-item-files.test.ts` and `stream-responsiveness.test.ts` pass (37 tests), with a start p99 of 80 ms where `XDG_CONFIG_HOME` alone gave 2 s before.
