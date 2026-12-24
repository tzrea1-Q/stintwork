# 54 — Rare cases in parallel ticket rounds

Status: resolved
Blocked by: none

## What to build

The third review of `parallel-ticket-rounds` reported these five findings. The developer accepted them for that work item, because each needs unusual timing or has a small effect. Line numbers are those of commit 46b2a256.

The fourth review, of commit 2297bb59, reported two more, which the developer also accepted. The fifth review, of commit 8520988, added the last three; its major finding is ticket 59.

This waits for `parallel-ticket-rounds` to be merged.

## Acceptance criteria

- [x] The first launch of a ticket agent verifies who created the ticket worktree, as recovery does (`packages/server/src/stints.ts:3953`).
- [x] A single-ticket authorization whose ticket stops being eligible before its brief is written is recorded as that ticket's failed start, and the developer can authorize another ticket (`packages/server/src/stints.ts:1425`).
- [x] The Implement gate uses the baseline recorded at authorization to decide which tickets need no merge evidence (`packages/server/src/implement-gate.ts:52`).
- [x] A worktree and branch left by a failed dependency install are cleaned up after a successful retry, or shown with the reason they were kept (`packages/server/src/ticket-merge.ts:168`).
- [x] Both retry controls use one shared check for whether a ticket can be retried (`packages/web/src/work-item/requests/SequenceBanner.tsx:253`).
- [x] An authorization that stopped because the tickets could not be read is recorded as paused. After the tickets are repaired offline and the app restarts, no ticket starts without a new authorization (`packages/server/src/stints.ts:1594`).
- [x] A risky file is attributed to a stint only if the current file content came from that stint. Otherwise it is shown for the branch (`packages/core/src/attention.ts:167`).
- [x] While several tickets wait for a reply, the conversation still shows the authorized scope and the remaining tickets (`packages/web/src/work-item/Conversation.tsx:522` at 8520988).
- [x] Known reasons that block the recovery of a ticket round are shown in the developer's language. Diagnostics from Git and other tools stay as they are (`packages/server/src/stints.ts:1988` at 8520988).
- [x] One function formats the ticket and stint source label for the request area, the gate card, the needs-you queue and the overview (`packages/web/src/work-item/requests/RequestArea.tsx:410` at 8520988).
- [x] One regression test per case.

## Comments

Implemented the remaining retry, attribution, conversation and source-label cases with regression coverage. Verified with focused tests and the web/core suite, typecheck, lint and format checks.
