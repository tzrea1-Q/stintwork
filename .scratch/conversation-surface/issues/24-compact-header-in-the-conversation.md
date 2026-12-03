# 24 — Compact the work item header around the conversation

Status: ready-for-agent
Blocked by: 19

## What to build

At 390 px the comparison shows about 265 px of chrome above Stintwork's conversation: top navigation, a cross-item "Permission requests need your attention" banner, the title, two button rows and a metadata line. The reference uses one 50 px header line. The banner also stays at 1440 px while the developer is already in a conversation.

In `packages/web/src/work-item/Header.tsx` and the drawer layout, while the conversation is shown keep the title and actions on one line. Put the metadata and secondary actions in the overflow or details, and wrap the title to at most two lines. Show cross-item attention through the Needs you badge, not a banner, inside an open work item; keep the banner elsewhere if it is still needed. Compare `apps/web/src/components/chat/ChatHeader.tsx`.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] At 390 px the conversation starts within about 120 px of the top; at 1440 px the header is a single line; no cross-item banner inside an open work item; all moved actions remain reachable by keyboard.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: question waiting at 390 zh-CN dark and 1440 en light.

## Comments
