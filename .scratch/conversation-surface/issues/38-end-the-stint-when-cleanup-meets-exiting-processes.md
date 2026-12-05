# 38 — End the stint when cleanup meets exiting processes

Status: resolved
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

- [x] Process-ownership tests cover a group whose members are exiting or zombies, including a `SIGCONT` that returns `EPERM`. The stint ends with a checkpoint. A live, unverifiable writer still blocks.
- [x] A server test covers a close-stage request whose cleanup was blocked and is then retried after the processes exit. The flow completes exactly once.
- [x] Unit and browser tests cover the close card's blocked-cleanup message and its retry, in en and zh-CN.
- [x] Verified on macOS with a real Codex stint: approving a stage ends the stint and advances it, at least three times in a row.

### 2026-12-04 — Codex (partial)

Injected process-control tests reproduce exiting/zombie rows and SIGCONT EPERM. After a verified group kill, cleanup treats only identity-matched exiting rows or zombies as stopped; a live writer or failed inspection remains blocking. A local macOS fork/setsid probe sent SIGKILL then SIGCONT to 50 process groups: 48 calls succeeded and 2 returned EPERM. The reusable `scripts/probe-process-group-exit.py` subsequently reported 44 successes and 6 EPERM results. Neither run used a Codex process tree or establishes a suitable Codex cleanup timeout. The close-card explanation, safe same-server retry, checkpoint integration, three real Codex approvals and the remaining tickets are unfinished; status remains open.

### 2026-12-04 — Codex (completion)

The five-second post-SIGKILL bound keeps the freeze budget separate. The macOS group probe reproduced intermittent SIGCONT EPERM; 12 simulated Node adapter/agent/shell trees exited in 4 ms median and 9 ms maximum. The diagnostic `scripts/probe-process-group-exit.py` remains available and does not launch Codex. A blocked finalization retains its ownership proof, reports the cleanup reason and any live PID in the close card, and retries verification before recording cleanup, checkpointing and completing the same close once. Added injected process tests, server retry/idempotence coverage, bilingual card tests and `e2e/close-stage-cleanup.spec.ts` (1440/390 px, en/zh-CN). Affected unit tests, typecheck, lint (14 baseline warnings), format:check and git diff --check passed. The browser spec was authored but not run in the sandbox; real Codex/macOS verification remains unchecked.

### 2026-12-04 — Codex (loaded-host follow-up)

Extended the freeze/kill budget to five seconds and reused the owner's verified process snapshot for the first adapter check while retaining independent identity checks around signals. Added injected 300 ms process scans and preserved the original operation error ahead of cleanup errors, including during preparation and authentication handling. The reported main-checkout path is the preparation record's project-root placeholder: readiness runs before worktree creation, and the old log does not establish whether readiness itself failed or only its cleanup failed.

Affected injected ownership/readiness tests and the preparation-log server test passed. A full adapter-cache test attempt could not verify real process cleanup because the sandbox denied native `ps`; its nine process-dependent cases failed for that reason and need an outside-sandbox rerun. The readiness handshake may open a temporary ACP session in the project root without sending a work prompt; the historical log cannot show whether that session opened.

Typecheck, lint (14 baseline warnings), format:check and the affected injected tests passed. The current log contains no recoverable original readiness error; any temporary preparation session has no work prompt and is not the work-item stint.

### 2026-12-04 — Coordinator

Verified on macOS with real Codex 0.173.0 (adapter 2.1.1) in a scratch project, using the CLI build of this branch. A driver answered the agent's questions, accepted the plan and posted close-stage.

- Before the load fixes, with load average about 25, a start failed with "Cleanup budget expired before SIGKILL". At about 8, three Clarify stints in a row closed with all four steps done and advanced to Spec. Close to stint end took 11.0, 11.9 and 13.5 s.
- After ad22c4b, with the full browser suite running at the same time (load average 24–27), three more stints in a row closed with all four steps done and advanced to Spec. Each created a checkpoint. Close to stint end took 26.7, 25.5 and 28.9 s.
