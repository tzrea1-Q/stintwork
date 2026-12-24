# 53 — A re-review checks the fix

Status: needs-triage
Blocked by: none

## What to build

Three reviews of `parallel-ticket-rounds` reported 9, 7 and 10 findings. Each report was new: the re-review gets the same brief as the first review, with the whole branch as its diff range (110 files, about 11,000 added lines). It is not given the findings that the fix addressed or the developer's decisions. On a branch that size another full review nearly always finds another edge case, so the loop does not end by itself.

ADR 0033 says that a fix is followed by "one re-review against the fix checkpoint". Record what that review covers in a new decision record.

The developer asked on 2026-12-24 why findings are not simply fixed, and chose this rule. It supersedes the matching part of ADR 0033:

- Blocker and major findings go back to a fix without asking, at most three automatic fixes in a row for one Review.
- The first review's minor and nit findings go into the first fix, as today. Minor and nit findings that first appear in a re-review are recorded as follow-ups and do not stop the round.
- A re-review covers the fix, not the whole branch.
- The developer is asked only when the gate is ready to approve, when a blocker or major finding remains after the third fix, or when the agent has a question for them.

This waits for `parallel-ticket-rounds` to be merged, because that work item changes the brief and the stint server.

## Acceptance criteria

- [ ] A re-review with blocker or major findings starts the next fix by itself, up to three automatic fixes in a row. A developer's send-back starts a new count. A restart neither loses nor repeats a fix.
- [ ] Minor and nit findings that first appear in a re-review get the decision "follow-up", are listed on the gate card, and do not make the gate wait. The developer can still send them back.
- [ ] After the third fix, the gate card says that three fixes were made, which findings remain, and offers another fix or approval.
- [ ] Unresolved questions in a fix handoff still stop the round.
- [ ] A new decision record holds the rule, and ADR 0033 points to it.

- [ ] The brief of a re-review lists the findings sent to the fix, and asks for each whether it is fixed.
- [ ] Its diff range starts at the commit that was reviewed before the fix. The whole branch stays available as context.
- [ ] It reports a new finding only if the fix introduced it, or if it loses data, crashes or blocks the workflow in ordinary use.
- [ ] It lists the findings the developer accepted or resolved, with their reasons, and asks the agent not to report them again.
- [ ] A merge-conflict fix also covers what the merge brought in.
- [ ] A review that the developer starts independently still covers the whole branch.
- [ ] The gate card shows for each earlier finding whether the re-review found it fixed.
- [ ] Core and server tests cover the brief after an automatic fix, a send-back and a conflict fix.
