# 14 — Show live progress

Status: ready-for-agent
Blocked by: none

## What to build

Adapt `apps/web/src/components/chat/TimelineWorkGroupRows.tsx` (`ThinkingTimelineRow`, `LiveActivityRow`, `LiveActivityContent`, `ActivityShimmerOverlay`), `MessagesTimeline.tsx` (`WorkingTimelineRow`), `AgentElapsed.tsx`, `apps/web/src/lib/tickTextContent.ts`, `ThreadStatusLine.tsx` and `TimelineToolActivityIcon.tsx` (`ToolActivityIconView`). Wire these to Stintwork's live timeline and composer; remove the plain streaming paragraph in `packages/web/src/StintStream.tsx`.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Show a thinking row and live activity with its tool icon and shimmer, an updating elapsed working row and a status line above the composer. Live activity remains visible without opening a disclosure; state changes and late events do not duplicate rows. Remove the null working row and plain streaming paragraph.
- [ ] Unit-test live state, tool changes, elapsed updates and transition to replay. Respect the motion tokens, visibility, reduced-motion and viewer settings in ADR 0022/0023; coordinator reviews motion at normal speed and 10% speed.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments

