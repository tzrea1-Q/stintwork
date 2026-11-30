<!-- SPDX-License-Identifier: Apache-2.0 -->
# Watcher misses new ticket files

## Symptom

On macOS, a new ticket file under an existing `.scratch/<slug>/issues/` directory can be missed by the shared project server's file watcher. `/api/project` and live WebSocket snapshots do not show it until some later refresh, if one occurs. Edits to existing ticket files are observed. The v0.3 CLI uses the same project server and shares the bug. This is outside M21 desktop shell scope.

## Observed probes

The coordinator ran plain Node against a temporary Git repository with an existing work item and ticket. The regression test with a live client failed to receive the new ticket. These probes show that time since server start matters; a WebSocket client is not required to trigger the failure:

| Client and delay before adding the ticket | Result |
| --- | --- |
| No client; wait 10 seconds | Not seen within 6 seconds |
| Connected; wait 1 second or 4 seconds | Not seen |
| Connected; wait 10 seconds | Seen after about 3.1 seconds, twice |

Instrumentation of `watcher.on("all")` showed only `addDir .scratch` before chokidar emitted `ready`. Initial `addDir` events for `.scratch/board` and its `issues` directory, plus `add` events for the spec and existing ticket, arrived after `ready`. A subsequent write of `02-live.md` produced no watcher event and the API never showed it. The temporary root was under `/var/folders/`, a symlink to `/private/var/`; the desktop end-to-end fixture resolves the real path and still misses additions intermittently.

## Investigation and acceptance

Investigate `packages/server/src/index.ts`: the watcher setup in `start()` and the watch-path `add`/`unwatch` reconciliation in `refresh()`. Candidate directions to evaluate include waiting for chokidar's initial scan before treating the watcher as ready, watching parents of ticket directories, macOS recursive `fs.watch`, and checking directory mtimes in the existing 150 ms `metadataPoll`. Establish the actual mechanism and preserve existing edit detection and watch scope rather than assuming any candidate is the fix.

Once fixed, add a regression test in `packages/server/src/` using the existing temporary project-server fixture: connect to `/api/live`, add a ticket to an already existing issues directory, and assert that both a live snapshot and `/api/project` contain it within a few seconds. Exercise the relevant initialization timing deterministically, and confirm the test fails before the fix and passes after it. Cover the no-client case as appropriate to the diagnosed mechanism.

**Codex, 2026-11-29:** Added scoped directory metadata checks to the existing poll, refreshing snapshots and registering newly discovered files with the watcher. The default-backend reproduction failed both cases before the fix; afterward the focused addition, edit, removal and missing-directory tests passed, as did the server and worktree-file suites (33 tests). `pnpm typecheck`, `pnpm lint` and `pnpm format:check` passed with dependency auto-verification disabled for the shared `node_modules`; lint reported 14 warnings and 8 infos.
