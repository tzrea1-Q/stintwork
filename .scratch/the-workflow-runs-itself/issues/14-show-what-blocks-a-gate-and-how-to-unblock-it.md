# 14 — Show what blocks a gate and how to unblock it

Status: resolved
Blocked by: 12

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the developer stopped at "Review is done, waiting for your approval" with a greyed-out approve button. The banner listed "All review findings resolved or accepted" as if it were met; two findings were undecided, and the checks had failed on twelve timing-sensitive tests unrelated to the change. Nothing said what to do next. The maintainer has decided that a developer may approve over failed checks by giving a reason. Record that decision in a new ADR, numbered after the highest number on this branch, and update ADR 0033 and the M23 spec where they say failed checks block approval.

## Acceptance criteria

- [x] A gate card whose approval is blocked names each unmet condition first, in words that say what is missing (for example "2 findings need your decision", "test failed: 12 tests"), each with the single action that resolves it: open the findings, rerun checks, start Review. Met conditions follow, collapsed. The disabled approve button says why it is disabled.
- [x] For Review, each finding can be accepted or sent back from the gate card or the Review panel. Sending one or more back starts the fix in Review, as ticket 07 does.
- [x] When the only unmet condition is failed checks, the developer can choose **Approve with failed checks**, give a required reason and approve. The approval commit and the conversation record the failed checks, their commit and the reason. Stale evidence and undecided findings still block approval.
- [x] Check results in the conversation show each check's status, duration and, for a failure, the failing test names or the last lines of output, with a link to the full output.
- [x] Fake ACP public-action tests cover each blocked condition and the failed-checks approval. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-14 — Claude: Implemented by Codex (`fd7567a`, two expectation updates by me in `4a73c2c` and an earlier commit) and verified outside the sandbox.
- [ADR 0034](../../../docs/adr/0034-approve-review-over-failed-checks-with-a-reason.md): when failed checks are the only unmet Review condition, the developer may approve with a required reason. The local and GitHub routes enforce the same rule; undecided findings, stale evidence and running checks still refuse with their own codes. The approval record and the conversation keep the failed check names, their commit and the reason. ADR 0033 and the M23 spec point to it.
- Unmet conditions are labelled by what is missing ("2 findings need your decision", "Checks failed: test") instead of the met wording, and come first on the gate card, each with one action button; met conditions fold. The disabled approve button states why. Undecided findings are compact rows with Accept with reason and Send back. Check results show status, duration, the end of a failure's output and a link to the full log; a failing-test count is read from common runner summaries.
- `GateView` keeps the ordered conditions but no longer shows remedy text it cannot act on.
- Checks: core gate and evidence tests (1,062), `review-gate.test.ts` (63 of 65; the two restart cases also fail on base), `github-gates.test.ts` (65, after Codex corrected the fixture's ticket-inclusive digests), `finding-decisions.test.ts`; browser `review-gate-blockers`, `review-round`, `review-close-stage`, `review-fix` (108; I fixed an ambiguous Send back locator in `review-fix`). My screenshot review sent back plain-text actions, full finding cards inside the banner, an English fixture line and a dialog without Cancel; all fixed before merge. `gate-output.test.ts` still encoded the old met-style labels; I updated its expectations to the new unmet labels.
- Not done here: "Start Review stint" and "Open Review" still sit side by side under the gate card; the conversation redesign covers that.
