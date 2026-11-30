<!-- SPDX-License-Identifier: Apache-2.0 -->
# Diagnose handoff

The macOS directory watch can deliver no event for a newly created ticket within the live-update deadline. Chokidar therefore has no reason to rescan the issues directory or register the new file. The shared project server keeps serving its cached snapshot until another change triggers a refresh. This reproduced at `c056c7f` on macOS 26.5.1 arm64 with Node 22.22.3 and Chokidar 4.0.3.

## Where the update stops

- The existing project-server fixture started with ticket 01. After the initial WebSocket snapshot, adding ticket 02 produced no matching message within three seconds. HTTP still returned `[1]`. With no WebSocket connected, the running HTTP server also returned only `[1]` through the three-second deadline.
- Before the missed write, Chokidar listed ticket 01 under `issues` and had installed its directory watch. The write changed the directory mtime. The new path passed the server's ignore filter. There was no raw or normalized event for it and no call to `unwatch`. Editing ticket 01 then produced a file-level `change`. The resulting snapshot showed its new status and ticket 02 together. Chokidar's own directory listing still contained only ticket 01.
- With all configured watch roots present at startup, the initial `add` for ticket 01 preceded `ready`. Writing ticket 02 immediately after startup still left HTTP at `[1]`. This isolates the failure from late initial events, which can themselves trigger a refresh and mask a missed addition.
- A separate Node probe watched the issues directory directly, its canonical path, and the canonical `.scratch` ancestor recursively. In a run outside the sandbox, none reported the new filenames during the 19-second observation, across the macOS temporary directory, `/private/tmp`, and a temporary directory in this worktree. A watch on the existing file reported its edit within 14 ms. This identifies the missing input at the Node directory-event boundary.

The watch handler debounces file events, then calls `refresh(paths)`. Both HTTP and WebSocket use the resulting snapshot. The independent 150 ms poll checks Git metadata and worktree presence. Creating a ticket changes neither. The watch setup and refresh logic are in [index.ts](../../packages/server/src/index.ts). The metadata comparison and worktree watch scopes are in [work-item-files.ts](../../packages/server/src/work-item-files.ts).

## Reproduce and compare

The [reproduction patch](reproduce.patch) adds two cases to the existing server fixture, one with a live client and one without. Both seed every configured watch root, wait for server startup, and create one ticket. The live case also waits for the first snapshot before writing. Neither uses a startup sleep. Run from the root of this worktree.

```sh
git apply .scratch/watcher-misses-new-files/reproduce.patch
node_modules/.bin/vitest run packages/server/src/index.test.ts -t 'a new ticket reaches'
env CHOKIDAR_USEPOLLING=1 node_modules/.bin/vitest run packages/server/src/index.test.ts packages/server/src/work-item-files.test.ts
git apply --reverse .scratch/watcher-misses-new-files/reproduce.patch
```

The default-backend reproduction failed both cases. The live case timed out at 3,000 ms and the no-client case observed `[1]` instead of `[1, 2]`. The polling comparison passed all 32 tests, including both additions, existing edits, atomic replacement, scoped watching, and worktree registration and removal. In a separate timed polling run, the addition reached live and HTTP in 211 ms, and edits to tickets 01 and 02 reached the live client in 207 ms and 195 ms respectively.

After removing the reproduction patch, the default backend passed 29 of the 30 existing tests in those two suites, including the ticket edit checks. The existing test for directories absent at startup timed out at ten seconds and timed out again in isolation. Project formatting and typecheck passed. Lint exited successfully with 14 warnings and eight informational diagnostics in the existing tree.

## Fix-stage decision

The smallest verified candidate is to select Chokidar's existing polling backend on macOS in the shared server, retaining its current scope, symlink filter and refresh path. Polling adds periodic stats for watched entries. Idle cost on a large project remains unmeasured. A narrower directory-mtime fallback would need to account for worktree changes and arrange edit detection for each newly discovered ticket. Refreshing the snapshot alone left ticket 02 outside Chokidar's file watches in the trace above.

The workflow remains at the developer's Diagnose gate. The patch is saved here for the Fix stint.
