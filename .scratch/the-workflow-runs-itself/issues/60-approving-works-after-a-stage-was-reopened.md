# 60 — Approving works after a stage was reopened

Status: ready-for-agent
Blocked by: none

## What to build

`parallel-ticket-rounds` had been approved in Review, moved to Ship, and returned to Review to resolve merge conflicts. "Approve everything and go to Ship" then did nothing: the request returned 200, the card disappeared, and after reopening the work item the same card was there again. Every work item that returns from Ship to Review is stuck in this way.

`POST /api/work-items/:slug/close-stage` (`packages/server/src/stints.ts`) treats `item.stages[stage].approved` as "already approved" and marks the approval step done. After a reopen the old `approved` record is still there, followed by a newer `reopened` record. Core already has `approvalReopenState` for this question.

The finished progress file also stays behind, so the snapshot reports `hasCloseStageProgress` for a stage that was never approved.

Verified on a copy of the project on 2026-12-24. The direct route `/gates/review/approve` works, because it does not look at the old record.

## Acceptance criteria

- [ ] After a reopen, approving through the gate card records a new approval, accepts what the card named, and moves the work item to the next stage. This covers Ship to Review through "resolve conflicts" and "send back", and an earlier stage that was reopened.
- [ ] A stage whose current approval is valid is still treated as approved, so a repeated request stays harmless.
- [ ] Every other place that reads `stages[...].approved` handles a later `reopened` record. Each is checked, and changed where it is wrong.
- [ ] Saved progress whose approval step is done, for a stage that is still current and not approved, is discarded. A work item that is already stuck recovers without editing files.
- [ ] The web app never hides the card on a success response that did not change the stage. It shows that nothing was approved, with the reason.
- [ ] Server tests cover conflict fix, re-review and approval in one flow with real Git.
