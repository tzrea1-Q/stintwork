# 15 — Render steps and replies

Status: ready-for-agent
Blocked by: none

## What to build

Replace the conversation's per-event `packages/web/src/StintStream.tsx` rendering for live and replay with reference-adapted rows. Adapt `apps/web/src/components/chat/TimelineWorkEntryRow.tsx` (`SimpleWorkEntryRow`) and `TimelineWorkEntryRow.logic.ts` (`buildToolCallExpandedBody`, `workEntryIconName`); expanded `TimelineWorkGroupRows.tsx` (`WorkGroupSection`); `ShellCommandBlock.tsx`, `CommandOutputPanel.tsx`, `DiffStatLabel.tsx`; `TimelineAssistantRows.tsx` (`AssistantTimelineRow`, `ProposedPlanTimelineRow`), `MessageCopyButton.tsx`, `ProposedPlanCard.tsx`, `TimelineUserMessageRow.tsx` (`UserMessageRow`); and `apps/web/src/components/AnimatedHeight.tsx`. Retain the existing row model and follow behaviour.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Expanded groups show individual steps with tool icons, commands and scrollable output, file edits and diff statistics. Assistant messages offer copy, plans use a readable plan card, and developer messages are bubbles. Expand and collapse animates with Stintwork motion tokens and respects reduced motion. Live and replayed stints, including old logs and late updates, produce the same ordering and detail.
- [ ] Unit-test row rendering, command/output and edit details, copy, plan, keyboard disclosure and live/replay equivalence; preserve permissions, scroll anchoring and existing event information.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments

