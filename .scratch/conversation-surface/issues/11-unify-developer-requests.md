# 11 — Show what needs the developer in the composer area, one at a time

Status: ready-for-agent
Blocked by: 10

## What to build

Port the approval and user-input composer state (`activePendingApproval`, `isComposerApprovalState`) from the pinned reference's `apps/web/src/components/chat/ChatComposer.tsx`, and adapt `ComposerPendingApprovalActions.tsx`, `ComposerPendingUserInputPanel.tsx` and `ComposerBannerStack.tsx` in the same directory. Use their request presentation and selection behaviour for Stintwork's existing actions, not their product copy. Replace the scattered controls in `packages/web/src/work-item/Composer.tsx`, `Footer.tsx`, `Conversation.tsx`, `packages/web/src/StintStream.tsx`, `PermissionAnswer.tsx`, `PermissionDetails.tsx`, `MemoryProposal.tsx`, `GateView.tsx` and `NeedsYouQueue.tsx`. [Spec](../spec.md#implementation-decisions)

Use Variant D tokens and Stintwork's vocabulary (work item, stint, stage and gate). Do not use the reference's name, copy or assets in the product. Add the headers required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md) to adapted files. The reference is pinned at `f98130d9b5518d36d789b0c718ba7e96a55c4397`.

## Acceptance criteria

- [ ] Above or in place of the composer show one current request, “1 of N” and previous/next controls. Use this fixed order: (1) permission with requested operation and existing allow/deny options; (2) waiting for a reply, with the composer as answer, a short excerpt of the last agent message and “Show in conversation”; (3) Finish stint when waiting and no replies are queued; (4) memory proposals one at a time, with path, rejection warning, diff in the right panel or expandable, Accept and Reject; (5) gate requirements, Approve and ticket 08's Unresolved confirmation.
- [ ] A successful decision leaves a one-line read-only timeline record identifying its outcome and subject. Remove action controls from inline permission and memory-proposal cards, the gate card and footer, so each request has exactly one place to act. Keep historical and recovered permission binding rules, failure feedback, proposal restoration warning, gate conditions and confirmation intact.
- [ ] Needs you lists the same requests in the same order; selecting one opens its work item's conversation with that request active. Navigation, decision and composer remain reachable by keyboard and at 390 px. Existing server actions and tests retain their contracts.
- [ ] Unit-test queue ordering, selection, updates and removal, and the resulting timeline row logic, including simultaneous requests, failed actions, recovery and read-only records. Exercise existing actions through their public server tests and retain their contracts.
- [ ] Add Playwright specs at 1440, 1024, 768 and 390 px in en and zh-CN. Generate a real-sized browser fixture in test code, not from the private log: thousands of events with the `c72f9cb9` mix (message deltas, tool calls and updates, thoughts, telemetry, edits, conversation state, replies and permission), preceded by a failed preparation attempt. Exercise this ticket's behaviour against it.
