# 32 — Remember a confirmed agent source across relaunches

Status: ready-for-agent
Blocked by: 31

## What to build

After every app relaunch, each agent is `not-prepared` until the person confirms its source again, even when nothing about it changed. In the maintainer's walkthrough (2026-12-17) this stopped a running ticket sequence after the app was relaunched. Ticket 31 made the confirmation reachable from a paused sequence; this ticket removes the needless repeat.

Ticket 31's investigation: the confirmation is held only in server memory (`confirmedSources` in `packages/server/src/stints.ts`), and `inspectAgentAvailability` in `packages/agents/src/availability.ts` starts every agent as `not-prepared` with no previous availability. `packages/agents/src/adapter-cache.ts` reuses verified cache entries and asks its `beforePrepare` callback only on a cold cache, but the next-start retry route still requires an explicit confirmation after `agent-not-prepared`, and automatic starts reject `not-prepared` before preparation runs. ADR 0011 requires explicit consent on first use and a reusable verified cache. It does not require a new confirmation after each relaunch. ADR 0036 says authorized starts wait for the preparation they need.

The confirmation event today lacks the adapter cache key and lock digest, so it cannot yet be matched against everything the person reviewed.

## Acceptance criteria

- [ ] When the person confirms an agent source, the app records what they reviewed: agent, source kind, executable path and identity, adapter version, adapter cache key and lock digest. The record is stored per machine, next to the verified adapter cache, not in a project.
- [ ] After a relaunch, an automatic start (next start, ticket sequence) or an ordinary stint start uses an agent without asking when the current preparation selection matches a recorded confirmation field for field.
- [ ] A changed executable, adapter version, cache key or lock digest asks again, as today. So does a corrupt or unreadable record.
- [ ] Server tests cover all three cases across a simulated relaunch (a new server over the same store), using a temporary store, never the real cache directory.
- [ ] If this needs a decision beyond ADR 0011, a new ADR records it.

## Comments
