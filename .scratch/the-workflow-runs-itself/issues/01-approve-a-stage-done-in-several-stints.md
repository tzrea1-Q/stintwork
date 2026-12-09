# 01 — Approve a stage done in several stints

Status: ready-for-agent
Blocked by: none

## What to build

Extend the M22 approval banner to close an Implement gate reached by finished ticket stints, as well as a single open or finished stage stint. In `stints.ts` the close-stage preview and write select `ticket === null`; `requests/queue.ts` also excludes ticket stints. `close-stage-progress.ts` persists one stint ID and one unresolved confirmation, while `developer-notes.ts` selects only the latest handoff. The memory proposal reader derives each stint/path diff from its own base and checkpoint, but rejection in `memory-proposals.ts` restores a whole file to that base; a later stint may have changed it again. Update the shared gate, local and GitHub approval paths and banner together. Do not start the next stage yet. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] A fixture with several completed Implement ticket stints exposes one approval banner, even when no stint is open. An ordinary stage stint can still be closed while open or already ended; pending work, queued replies, questions, plans and permissions block closing. Completed handoff and checkpoint steps are not repeated on retry.
- [ ] The banner presents every undecided memory proposal and unconfirmed Unresolved item since the previous gate, attributed to its stint. Decisions already made remain recorded; finishing one stint or starting another neither accepts nor confirms them. New or changed proposals pause for review and confirmation before approval.
- [ ] If two stints change one memory file, show each diff and a combined before/after with one decision. Accept records both; reject warns and restores the whole file before the earliest grouped change, removing both. A separately accepted or intervening ungrouped change is never overwritten: require reconciliation and a fresh preview. Recheck hashes and retain prior decisions.
- [ ] Public-action fake ACP and worktree tests exercise both gate shapes, local and GitHub approval, repeated close, confirmation and changed-file races. Browser specs use the existing banner at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long diffs, both colour schemes at 1440 and 390, and save screenshots. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
