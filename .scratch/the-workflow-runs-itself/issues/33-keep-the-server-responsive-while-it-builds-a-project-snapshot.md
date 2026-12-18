# 33 — Keep the server responsive while it builds a project snapshot

Status: ready-for-agent
Blocked by: 25

## What to build

Ticket 25 brought a stage approval at walkthrough scale down from minutes to about 1.4 s and 13 snapshot rebuilds. The server still blocks its event loop for one stretch of 270–290 ms on a loaded machine (`close-stage-performance.test.ts`, walkthrough-scale case, `STINTWORK_PERF=1`), and for 440–540 ms when another test run competes for the CPU. During that stretch it answers no other request and sends no live update.

The stretch is a full project snapshot built synchronously: `indexProject` in `packages/core`, called from `resolveProjectSnapshot` (`packages/server/src/project-snapshot.ts`) and `buildSnapshot`/`readSnapshot` (`packages/server/src/index.ts`), plus the synchronous work the close-stage handler does next to it. A single snapshot took 164–343 ms in those runs.

Measure first: profile the walkthrough-scale case (`node --cpu-prof` or timestamps) and name the steps inside one snapshot build that take the time, before choosing between making the build incremental (rebuild only the work items a change touched) and making it yield between work items.

## Acceptance criteria

- [ ] The profile's findings are recorded here before any change.
- [ ] On the walkthrough-scale harness, three consecutive runs keep the maximum timer gap under 250 ms, and the case asserts it.
- [ ] Snapshot results are unchanged: existing snapshot, close-stage, memory proposal, gate and next-start tests pass unchanged in meaning.

## Comments
