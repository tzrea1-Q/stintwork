# 19 — Keep the composer and stack requests above it

Status: ready-for-agent
Blocked by: none

## What to build

The 2026-12-02 same-content comparison (reference replay transcripts played through both apps) showed the composer disappearing whenever a request exists: the reply box moves inside a bordered "Requests" box with a title row and pagination. After every ordinary turn a "Waiting for your reply" request repeats the agent's last message as raw Markdown with "Show in conversation". The reference keeps one composer card at the bottom at all times; a pending question, plan or stage-close card sits directly above it, attached to its top edge, with no extra title row.

Rework `packages/web/src/work-item/Composer.tsx` and `packages/web/src/work-item/requests/` against `apps/web/src/components/chat/ChatComposer.tsx`, `ComposerSurface.tsx`, `ComposerFooterControls.tsx`, `ComposerPrimaryActions.tsx`, `ComposerPendingUserInputPanel.tsx` and `ComposerBannerStack.tsx`:

- The composer is always present while a stint is open: a rounded two-row card (text area, then a footer). The footer shows the stint's agent and permission level as quiet labels on the left and the primary action on the right (Send, Stop, or Submit while a question is pending). Drop the separate "Enter to send" hint line; keep the shortcut in the placeholder or tooltip.
- Remove the reply-waiting request. Waiting for a reply is the composer's resting state; Needs you still lists it.
- A pending question, plan or stage-close card renders directly above the composer, attached to it, with no "Requests" title. When several are pending, show a small "1 of 2" switcher inside the card header only then. Question option keys render as small bordered key caps, as in the reference.
- "Jump to latest" sits centred above the composer, not at the page edge.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] With no request, while working, with a question, plan or stage-close card, and while a permission is pending, the composer card stays at the bottom with Stop available during a turn. No reply-waiting request remains, and the last agent message is never repeated outside the timeline.
- [ ] Stacked cards attach to the composer; the switcher appears only with more than one card; keyboard order runs card then composer; Needs you still opens the right card.
- [ ] Unit-test composer states and stacking; update the request specs.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: question waiting, turn finished (resting composer), stage-close card.

## Comments
