# 24 — Compact the work item header around the conversation

Status: resolved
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

### 2026-12-03 — Codex

Compacted the conversation header to one row, with the stage beside the title and inspection plus type, milestone, stage and branch in the overflow menu. The global bar stays available at phone widths; Needs you carries cross-item attention while a work item is open, and the board/overview banner remains outside it. Inspection returns focus to the overflow trigger. Other work item views keep their existing headers. Reviewed the pinned reference `apps/web/src/components/chat/ChatHeader.tsx` for the layout; no reference source was copied. Added viewport, theme, language, geometry, keyboard and shared-view coverage. The coordinator's same-transcript comparison remains to be performed outside the sandbox.

Checks: web unit suite (116 files, 1,231 tests), repository typecheck, lint and format:check passed; Playwright test discovery listed 873 tests. Browser execution and geometry measurements remain for the coordinator outside the sandbox.

**Coordinator, 2026-12-03 — same-transcript comparison, merged:**

I played the reference `question` transcript at 390 zh-CN dark and `approval` at 1440 en light. The work item header is one line: title, stage chip, Work item details, overflow and close. Inspect and the metadata are in the overflow. The cross-item banner no longer shows inside an open work item.

At 390 the conversation divider starts about 130 px from the top, against roughly 200–265 px before. The global top bar stays by design so Needs you, search and settings remain reachable. That bar accounts for the remaining difference from the reference's single line.

Checks outside the sandbox:
- Browser suite: 872 of 873 passed. The one failure is the known `motion-board` load flake.
- Web units 1,231 passed.
- Typecheck, lint and format pass.
