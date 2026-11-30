# 07 — Decide memory proposals at the stint that produced them

Status: ready-for-agent
Blocked by: 01

## What to build

After a checkpoint, let the developer inspect each proposed change to project memory and use the existing Accept and Reject actions from the originating stint. [Spec, story 9](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Show each checkpoint-derived proposal beside its own stint with the file path and diff. Use a fixture with two stints to verify that a proposal stays with the stint that produced it.
- [ ] Before rejection, show the existing warning that rejecting restores the whole file to the stint’s base. Accept one proposal and reject another inline. Verify the accepted change is kept and the rejected file is restored through the existing decision action.
- [ ] Verify each successful decision updates the matching Needs you item and Clarify’s memory-proposal condition. Keep the condition pending until the last decision succeeds. A failed decision remains actionable and displays its error.
- [ ] Exercise both decisions in the browser fixture and check that each outcome survives refresh. At 1440, 1024, 768 and 390 px in English and Simplified Chinese, the path, warning, diff and both actions remain reachable.
