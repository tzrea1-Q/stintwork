# 55 — Remember an agent that was already prepared

Status: needs-triage
Blocked by: none

## What to build

After a relaunch, "Resolve with Codex" stopped with a request to prepare the agent. The developer pressed Prepare, and the same start then worked at once. Nothing had to be prepared: the adapter had been in the cache for weeks and the Codex executable had not changed.

Ticket 32 stores a confirmation in `source-confirmations.json`. `prepareAgentAdapter` calls `beforePrepare`, the only place that records it, only when the adapter must be downloaded (`packages/agents/src/adapter-cache.ts`). With a warm cache nothing is ever recorded. An automatic start then finds no record for the agent and answers 409 before preparation runs (`packages/server/src/stints.ts`, in `startStint`). So the first automatic start after every relaunch fails on a machine whose cache is older than ticket 32. On the maintainer's machine the file does not exist.

## Acceptance criteria

- [ ] With a verified adapter in the cache and no confirmation record, an automatic start after a relaunch runs without asking. This covers the next stage, a ticket sequence, a fix, a re-review and a conflict fix.
- [ ] A successful start or a confirmed preparation leaves a record, with a cold or a warm cache.
- [ ] An adapter that must be downloaded still asks first, as ADR 0011 requires. So does a changed executable, adapter version, cache key or lock digest compared with an existing record.
- [ ] When asking is needed, the conflict card starts the fix after one confirmation, without a second click.
- [ ] A failure to write the record is logged. Today it is swallowed.
- [ ] Server tests cover a warm cache without a record across a simulated relaunch, using temporary directories only.
