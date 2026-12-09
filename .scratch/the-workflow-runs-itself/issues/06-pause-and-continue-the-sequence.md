# 06 — Pause and continue the sequence

Status: ready-for-agent
Blocked by: 05

## What to build

Complete the sequence's pause and continuation paths. `stints.ts` has separate reply, interrupt and end-without-approval actions: composer Stop cancels a turn but keeps its stint, while ending it produces a stopped stint. The tracker may have unresolved, deferred, cyclic or unavailable dependencies; do not turn those states into success or silently schedule another stint. Reuse the intent and conversation record from 03 and the sequence from 05. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] An unresolved ticket stays open, explains why and offers a reply. Stop cancels only the turn and pauses; a reply resumes the same stint and automatically re-evaluates after its next normal settled turn, with no Resume control. Queued replies and uncertain delivery retain M22 safeguards.
- [ ] Ending without approval or a failed stint pauses even if the ticket is resolved, and offers an explicit Retry or Resume. No eligible ticket shows blocked, deferred, unknown or cyclic dependencies and a Resume action after tracker correction. Unavailable tracker evidence pauses without guessing; no sequence advances on a timer or window opening.
- [ ] Fake ACP public-action tests exercise unresolved status, Stop/reply, failure, end without approval, cyclic or deferred dependencies, tracker failure and recovery, and verify no duplicate starts. Browser specs cover explanations and actions at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
