# 38 — End the stint when cleanup meets exiting processes

Status: open
Blocked by: none

## What to build

The developer reported this in the third M22 walkthrough on 2026-12-04, on work item `adr-numbers-collide-across-branches`. They clicked "批准并进入规格" (Approve and move to Spec) and the close card stopped at "交接 · 失败" (Handoff · failed) with the message "无法收集交接" (Could not collect the handoff). The checkpoint, memory and approval steps stayed pending.

The handoff was in fact collected. The stint log (`6f828034…`) records the handoff at 01:43:22.668 and phase `finalization` at 01:43:22.670. No `ended` entry follows. The live server kept the stint `running` with `finishing: true`. This warning was raised:

> Cannot clean up current attempt … Frozen-writer release failed (SIGCONT to -84864: Error: kill EPERM). Original check: … Cleanup budget expired waiting for killed writers to exit.

When this was checked minutes later, no process in group 84864 was alive. Two things went wrong:
1. `stopStintProcesses` (`packages/agents/src/process-ownership.ts`) gave up after its 1-second budget while the killed Codex tree was still exiting. Then `kill(-pgid, SIGCONT)` returned `EPERM`. On macOS this happens when the group has only exiting or zombie members. The cleanup treated both as live, unverifiable writers, so the stint was blocked with no checkpoint.
2. The close card reported this as a handoff failure (`finish-in-progress`). The real cause, and what to do about it, were never shown.

Changes:
1. **Cleanup.** A group whose remaining members are all exiting or zombies counts as stopped. `EPERM` from signalling such a group is not a live-writer failure. Waiting for killed writers to exit gets a realistic bound, measured against a real Codex process tree. Ownership safety stays the same: a live, non-zombie writer that cannot be verified still blocks the checkpoint.
2. **Close card.** When the stint is blocked on cleanup, the handoff step shows the actual reason in plain language. It also shows the way forward. If the processes are now gone, a retry ends the stint and finishes the close. If they are not, it names the process and says what to do.
3. **Retry.** After processes have exited, retrying the close ends the stint, creates the checkpoint and completes the remaining steps without restarting the app.

## Acceptance criteria

- [ ] Process-ownership tests cover a group whose members are exiting or zombies, including a `SIGCONT` that returns `EPERM`. The stint ends with a checkpoint. A live, unverifiable writer still blocks.
- [ ] A server test covers a close-stage request whose cleanup was blocked and is then retried after the processes exit. The flow completes exactly once.
- [ ] Unit and browser tests cover the close card's blocked-cleanup message and its retry, in en and zh-CN.
- [ ] Verified on macOS with a real Codex stint: approving a stage ends the stint and advances it, at least three times in a row.

### 2026-12-04 — Codex (partial)

Injected process-control tests reproduce exiting/zombie rows and SIGCONT EPERM. After a verified group kill, cleanup treats only identity-matched exiting rows or zombies as stopped; a live writer or failed inspection remains blocking. A local macOS fork/setsid probe sent SIGKILL then SIGCONT to 50 process groups: 48 calls succeeded and 2 returned EPERM. The reusable `scripts/probe-process-group-exit.py` subsequently reported 44 successes and 6 EPERM results. Neither run used a Codex process tree or establishes a suitable Codex cleanup timeout. The close-card explanation, safe same-server retry, checkpoint integration, three real Codex approvals and the remaining tickets are unfinished; status remains open.
