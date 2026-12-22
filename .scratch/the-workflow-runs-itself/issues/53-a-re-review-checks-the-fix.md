# 53 — A re-review checks the fix

Status: needs-triage
Blocked by: none

## What to build

Three reviews of `parallel-ticket-rounds` reported 9, 7 and 10 findings. Each report was new: the re-review gets the same brief as the first review, with the whole branch as its diff range (110 files, about 11,000 added lines). It is not given the findings that the fix addressed or the developer's decisions. On a branch that size another full review nearly always finds another edge case, so the loop does not end by itself.

ADR 0033 says that a fix is followed by "one re-review against the fix checkpoint". Record what that review covers in a new decision record.

This waits for `parallel-ticket-rounds` to be merged, because that work item changes the brief and the stint server.

## Acceptance criteria

- [ ] The brief of a re-review lists the findings sent to the fix, and asks for each whether it is fixed.
- [ ] Its diff range starts at the commit that was reviewed before the fix. The whole branch stays available as context.
- [ ] It reports a new finding only if the fix introduced it, or if it loses data, crashes or blocks the workflow in ordinary use.
- [ ] It lists the findings the developer accepted or resolved, with their reasons, and asks the agent not to report them again.
- [ ] A merge-conflict fix also covers what the merge brought in.
- [ ] A review that the developer starts independently still covers the whole branch.
- [ ] The gate card shows for each earlier finding whether the re-review found it fixed.
- [ ] Core and server tests cover the brief after an automatic fix, a send-back and a conflict fix.
