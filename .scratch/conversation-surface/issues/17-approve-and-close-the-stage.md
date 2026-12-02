# 17 — Approve and close a stage in one action

Status: ready-for-agent
Blocked by: 16

## What to build

Replace the separate Finish, memory-proposal and gate requests with one stage-close card in `packages/web/src/work-item/requests/queue.ts` and its request UI. Use the existing `gateReadiness`, handoff, checkpoint, proposal and gate actions. For request presentation consult `apps/web/src/components/chat/ComposerPendingApprovalActions.tsx` and `ComposerBannerStack.tsx`; adapt only what is useful. Briefs and reply prompts explain how the developer closes a stage, so the agent does not direct the developer through controls. Localize handoff headings for display without breaking parsing.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] For a manual gate, show “Approve and move to <next stage>” when the stage stint waits for the developer or has ended `finished` or `stopped`. Explain blockers while work, queued replies, permissions or questions remain. The stopped path must reach the gate. No separate Finish or gate request remains; retain the separate abandon path from ticket 16.
- [ ] One close flow collects a handoff in the developer's language, checkpoints once, applies memory decisions and approves the gate. The same card lists proposals as a checklist accepted by default; unchecked means reject, with the existing whole-file restore warning. Confirm Unresolved items in the card, preserve the confirmation and record the approval at the correct commit. Starting the next stage remains separate.
- [ ] Proposals currently come from the base-to-checkpoint diff after the stint ends (`packages/server/src/memory-proposals.ts`, `packages/core/src/memory-proposals.ts`). If proposals or Unresolved items first appear after handoff/checkpoint, pause the same card for their review and confirmation; never silently accept newly discovered items or navigate elsewhere. Show each completed, pending and failed step, offer retry, and retain choices and progress through reconnect/restart. Repeated clicks, failure at each step and retry never repeat completed handoff, checkpoint, decisions or gate writes; expose missing evidence and do not approve on failure.
- [ ] Localize developer-facing handoff headings in en and zh-CN while keeping structured parsing and older English handoffs reliable. Unit-test parsing, card state, choices and prompt instructions. Public server tests cover waiting, finished and stopped stints, clean and changed checkpoints, post-handoff proposals, rejection restore, Unresolved confirmation, concurrent clicks, restart and failure/retry at every step.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments

**Coordinator, 2026-12-02:** Ticket 17 depends on 16 so its separate abandon path and turn-cancel semantics are established before the close flow replaces Finish. The other slices can merge independently.

**Coordinator, 2026-12-02:** Today proposals come only from the checkpoint, so every close with a memory edit would stop a second time. Before the click, derive a preview of the proposals from the stint's base to the current worktree, including uncommitted edits. Show that checklist in the card from the start, so a normal close takes one click. Pause after the checkpoint only for proposals that differ from the preview: new files, or files whose content changed after the preview. Proposals still become records only at the checkpoint.
