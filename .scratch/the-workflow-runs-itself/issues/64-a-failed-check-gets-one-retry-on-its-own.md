# 64 — A failed check gets one retry on its own

Status: resolved
Blocked by: none

## What to build

Checks fail for reasons that are not in the change. In `gui-dang-yi-jiao-fu-de-gong-zuo-xiang` (2026-12-25), 4 of 5,103 tests failed at the Review gate because the machine was busy: three timed out and one missed a 250 ms limit. All four passed when run alone on the same commit. The developer had to approve over a failed check and write a reason. The same 250 ms test failed one of two CI runs of PR #27 on a slow runner.

Running the whole check again is no answer: that run took 69 minutes. Only what failed should run again, once, with nothing else competing for the machine.

### In Stintwork

A check can have a **retry command**, which runs only what failed in the run just before it.

- In `.stintwork/config`, a check takes an optional `retryCommand`.
- Without configured checks, a `package.json` script named `<check>:failed` (for example `test:failed`) is the retry command of the default check `<check>`.
- Without a retry command nothing changes: a failure is a failure.

When a check fails, Stintwork runs its retry command once, right after it, in the same worktree and on the same commit. If that exits with 0 the check passes, otherwise it has failed. There is no second retry. A check that was cancelled, whose command is missing, or whose code changed gets no retry.

A pass on retry is never silent. The check says that it passed on retry, everywhere its result appears, and the output of both runs stays readable. Approval needs no reason for it.

### In this repository

- `pnpm test:failed` runs the tests that failed in the last `pnpm test`, one file at a time, only those tests.
- It never turns a broken run into a pass. It exits non-zero when there is no complete report of that run, when the run failed for a reason other than failed tests (a file that does not load, an unhandled error, a crash), when more than 10 tests failed, or when a failed test does not run again.
- CI runs it after a failed `pnpm test`, so the job shows both.

## Acceptance criteria

- [x] A failed check with a retry command that succeeds is recorded as passed on retry, with both durations and outputs. One that fails again is failed. One without a retry command behaves as before.
- [x] While the retry runs, the check shows that it is retrying. Cancelling stops it, and a server restart in the middle records the check as cancelled, never as passed.
- [x] Changed code or a changed commit between the two runs gives the same result as during any check.
- [x] Automatic review rounds, gate readiness and approval treat a pass on retry as a pass.
- [x] The check line, the check list, the gate card and the review page show "passed on retry" in `en` and `zh-CN`, and both outputs can be opened.
- [x] Older check logs still load.
- [x] An invalid `retryCommand` is reported like any other invalid check configuration.
- [x] `pnpm test:failed` has tests for each refusal above and for a flaky test that passes alone.
- [x] CI uses it. A decision record explains why a pass on retry counts, and `docs/getting-started.md` describes the setting.
