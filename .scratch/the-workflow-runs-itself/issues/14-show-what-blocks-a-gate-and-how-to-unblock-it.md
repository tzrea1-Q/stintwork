# 14 — Show what blocks a gate and how to unblock it

Status: ready-for-agent
Blocked by: 12

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the developer stopped at "Review is done, waiting for your approval" with a greyed-out approve button. The banner listed "All review findings resolved or accepted" as if it were met; two findings were undecided, and the checks had failed on twelve timing-sensitive tests unrelated to the change. Nothing said what to do next. The maintainer has decided that a developer may approve over failed checks by giving a reason. Record that decision in a new ADR, numbered after the highest number on this branch, and update ADR 0033 and the M23 spec where they say failed checks block approval.

## Acceptance criteria

- [ ] A gate card whose approval is blocked names each unmet condition first, in words that say what is missing (for example "2 findings need your decision", "test failed: 12 tests"), each with the single action that resolves it: open the findings, rerun checks, start Review. Met conditions follow, collapsed. The disabled approve button says why it is disabled.
- [ ] For Review, each finding can be accepted or sent back from the gate card or the Review panel. Sending one or more back starts the fix in Review, as ticket 07 does.
- [ ] When the only unmet condition is failed checks, the developer can choose **Approve with failed checks**, give a required reason and approve. The approval commit and the conversation record the failed checks, their commit and the reason. Stale evidence and undecided findings still block approval.
- [ ] Check results in the conversation show each check's status, duration and, for a failure, the failing test names or the last lines of output, with a link to the full output.
- [ ] Fake ACP public-action tests cover each blocked condition and the failed-checks approval. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
