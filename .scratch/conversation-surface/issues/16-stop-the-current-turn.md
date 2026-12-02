# 16 — Stop interrupts the current turn

Status: ready-for-agent
Blocked by: none

## What to build

Adapt `apps/web/src/components/chat/ComposerPrimaryActions.tsx` (`ComposerPrimaryActions`, `CollapsedComposerStopAction` and Stop phases) to `packages/web/src/work-item/Composer.tsx`. Remove `StopStint` from the segment header in `Conversation.tsx`; retain a less prominent end-without-approving action for abandoning a stint.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] While the agent works, the composer's Send becomes Stop. It sends ACP `session/cancel` for the current prompt turn, shows pending and landed states and handles timeout or failure with a retry. The stint stays open and waits for the developer; no handoff, checkpoint or gate approval occurs. The next reply reaches the same session. Define and display what happens to already queued replies; never silently lose or duplicate them.
- [ ] Ending without approving still ends with `stopped` and preserves handoff and checkpoint handling. Unit-test button state and duplicate clicks. Public server tests cover cancel, races with turn completion, failures, queued replies, subsequent reply and the separate stopped path.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments

