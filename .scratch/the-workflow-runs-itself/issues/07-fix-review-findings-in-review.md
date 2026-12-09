# 07 — Fix review findings in Review

Status: ready-for-agent
Blocked by: 02, 03

## What to build

Make developer send-back start a fix stint in Review with the implementation stage's agent. `finding-decisions.ts` currently records `sent-back` and reopens Implement; `latestReviewStint` in core `review-evidence.ts` identifies the latest stint by stage alone, so a fix in Review would hide the report. Carry the selected findings in the fix brief and intent, preserve Implement approval, and distinguish fix stints from actual Review reports. Existing sent-back records and their notes are historical, not new authorization. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Sending findings back from Review starts one fix stint in Review, with the chosen findings and implementation agent, and leaves Implement approval intact. The existing banner/divider records the reason and shows the fix brief and handoff; a subsequent real Review, not the fix, supplies current evidence.
- [ ] Existing sent-back decisions, notes, stage and approvals remain unchanged and do not trigger a start. The developer can explicitly continue from the recorded stage. Prior finding decisions do not silently accept new findings. A workflow with no implementation stage stays at its evidence gate with an explanation and finding-decision actions.
- [ ] Fake ACP public-action tests cover send-back, report selection, history and the no-implementation case. Browser specs cover the action and resulting Review conversation at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
