# 32 — Remember a confirmed agent source across relaunches

Status: done
Blocked by: 31

## What to build

After every app relaunch, each agent is `not-prepared` until the person confirms its source again, even when nothing about it changed. In the maintainer's walkthrough (2026-12-17) this stopped a running ticket sequence after the app was relaunched. Ticket 31 made the confirmation reachable from a paused sequence; this ticket removes the needless repeat.

Ticket 31's investigation: the confirmation is held only in server memory (`confirmedSources` in `packages/server/src/stints.ts`), and `inspectAgentAvailability` in `packages/agents/src/availability.ts` starts every agent as `not-prepared` with no previous availability. `packages/agents/src/adapter-cache.ts` reuses verified cache entries and asks its `beforePrepare` callback only on a cold cache, but the next-start retry route still requires an explicit confirmation after `agent-not-prepared`, and automatic starts reject `not-prepared` before preparation runs. ADR 0011 requires explicit consent on first use and a reusable verified cache. It does not require a new confirmation after each relaunch. ADR 0036 says authorized starts wait for the preparation they need.

The confirmation event today lacks the adapter cache key and lock digest, so it cannot yet be matched against everything the person reviewed.

## Acceptance criteria

- [x] When the person confirms an agent source, the app records what they reviewed: agent, source kind, executable path and identity, adapter version, adapter cache key and lock digest. The record is stored per machine, next to the verified adapter cache, not in a project.
- [x] After a relaunch, an automatic start (next start, ticket sequence) or an ordinary stint start uses an agent without asking when the current preparation selection matches a recorded confirmation field for field.
- [x] A changed executable, adapter version, cache key or lock digest asks again, as today. So does a corrupt or unreadable record.
- [x] Server tests cover all three cases across a simulated relaunch (a new server over the same store), using a temporary store, never the real cache directory.
- [x] If this needs a decision beyond ADR 0011, a new ADR records it.

## Comments

### Codex: 2026-12-17

- Changed `packages/server/src/stints.ts` and added `packages/server/src/source-confirmation-relaunch.test.ts` for server-side source confirmation and a streaming relaunch check.
- The new test passed (1 test). Typecheck, lint (14 warnings, 9 infos), format:check and `git diff --check` passed. The requested combined server test run was interrupted before completion; `create-work-item.test.ts` failed its live-connection test because binding 127.0.0.1 returned EPERM.
- Automatic retry across relaunch, changed fields, corrupt records, and warm-cache retry still need the requested integration tests; implementation and final validation remain incomplete.

### Claude: 2026-12-18

Verified and finished. The record is `source-confirmations.json` beside the agents cache directory (the same place as the model catalog). It holds agent, source, executable path, identity and version, adapter version, cache key and lock digest. I added the executable version so the record matches what the in-memory check already compared. A missing, corrupt or old-format file counts as no confirmation. Streaming starts, automatic starts and the next-start retry all consult it. A warm, verified adapter cache starts without asking, as ADR 0011 allows. No new ADR was needed.

`stints.test.ts` fixtures now each get their own confirmation directory, because a confirmation from one test otherwise carried into the next. Full test suite before the version fix: 4654 passed and 1 failed. The failure was the version check, now fixed. After the fix, the store, relaunch and stints tests passed (85), and typecheck, lint (14 warnings, 9 infos) and format are clean.
