<!-- SPDX-License-Identifier: Apache-2.0 -->
# A check may pass on one retry

A check may specify a command to retry only the failures from its first run. Run it once, immediately after a failed check, on unchanged code. If it succeeds, the check passes; retain both outputs and durations so the retry is visible. Cancellation, a missing first command or changed code does not trigger a retry.

A successful retry provides evidence that the check passed on the same code, so Review approval requires no failure reason. A failed retry remains subject to [the decision on approval over failed checks](0034-approve-review-over-failed-checks-with-a-reason.md).
