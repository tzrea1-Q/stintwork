# 41 — Recover a stint when startup inspection is slow

Status: ready-for-agent
Blocked by: none

## What to build

On 2026-12-06 the developer reopened the rebuilt app (40e51d0) to finish work item `adr-numbers-collide-across-branches`, stuck since the third M22 walkthrough. Recovery was blocked with "Writer inspection remained uncertain", so the stint stayed `running` and approval stayed unavailable with `agent-working`. No writer was alive. Nothing retries a blocked recovery until the app restarts.

In `stopStintProcesses` (`packages/agents/src/process-ownership.ts`), the startup scan runs up to 4 times, 500 ms apart, within 3 seconds. Any short-lived process of the same user that starts during a scan makes that scan uncertain, and only the fourth scan may dismiss processes that did not persist. If the time runs out after the second or third scan, recovery is blocked although no process was unreadable in every scan. Replaying the check later against the same recorded attempt cleared 16 of 16 times, but several runs took 2.5–2.8 seconds. In an isolated copy, recovery then ended the stint with its checkpoint, and approval reached Spec.

Changes:
1. **Budget.** Give the startup scan enough time for all its scans on a busy machine. A live writer, or a process unreadable in every scan, still blocks.
2. **Retry without a restart.** While recovery is blocked, the close card says why and offers Retry. Retry runs the same ownership check again and, if it passes, continues recovery normally. It never skips the check, and a second click during a retry does nothing. The warning goes away once recovery succeeds.

## Acceptance criteria

- [ ] Agent tests cover slow scans with changing short-lived processes (recovers), a live writer (blocks) and a persistently unreadable process (blocks).
- [ ] Server tests cover a blocked recovery that recovers on retry, one that stays blocked, and concurrent retries.
- [ ] Unit and browser tests cover the close card's reason and Retry, in en and zh-CN.
