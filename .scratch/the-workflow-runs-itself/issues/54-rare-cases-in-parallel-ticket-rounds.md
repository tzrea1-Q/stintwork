# 54 — Rare cases in parallel ticket rounds

Status: needs-triage
Blocked by: none

## What to build

The third review of `parallel-ticket-rounds` reported these five findings. The developer accepted them for that work item, because each needs unusual timing or has a small effect. Line numbers are those of commit 46b2a256.

This waits for `parallel-ticket-rounds` to be merged.

## Acceptance criteria

- [ ] The first launch of a ticket agent verifies who created the ticket worktree, as recovery does (`packages/server/src/stints.ts:3953`).
- [ ] A single-ticket authorization whose ticket stops being eligible before its brief is written is recorded as that ticket's failed start, and the developer can authorize another ticket (`packages/server/src/stints.ts:1425`).
- [ ] The Implement gate uses the baseline recorded at authorization to decide which tickets need no merge evidence (`packages/server/src/implement-gate.ts:52`).
- [ ] A worktree and branch left by a failed dependency install are cleaned up after a successful retry, or shown with the reason they were kept (`packages/server/src/ticket-merge.ts:168`).
- [ ] Both retry controls use one shared check for whether a ticket can be retried (`packages/web/src/work-item/requests/SequenceBanner.tsx:253`).
- [ ] One regression test per case.
