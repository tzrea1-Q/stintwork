# 21 — Open with the brief and fold whole turns

Status: ready-for-agent
Blocked by: 19

## What to build

The reference conversation opens with the developer's message as a bubble, and a finished turn folds into one "Worked for 8.7s ›" row that hides every step and intermediate message, leaving only the final message. Stintwork opens with a stint header carrying a status badge, then "Agent language: English" and "Codex ready · 15 s" rows, and never shows what was sent. Finished turns split into several "Worked for" rows; the showcase replay shows two identical "Worked for 8.8 s" rows, and intermediate messages and the Tasks row stay outside the fold.

Adapt the turn grouping in `apps/web/src/components/chat/MessagesTimeline.logic.ts`, `useTimelineRows.ts`, `TimelineWorkGroupRows.tsx`, `TimelineUserMessageRow.tsx` and `TimelineSystemDivider.tsx` into `packages/web/src/work-item/timeline/`:

- The first row of a stint is the brief, as a developer bubble that shows its first lines and expands to the full brief.
- One finished turn has exactly one "Worked for" row, which folds all steps, thoughts and intermediate agent messages; only the turn's final agent message stays visible. The active turn keeps the live behaviour from ticket 14.
- The stint divider is one slim line (stage · agent · time). Agent language, preparation time and status live in the divider's disclosure or the details panel, not as rows. Failed preparation remains a single expandable row.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Each stint begins with its brief bubble; each finished turn has one fold and one visible final message; no duplicate "Worked for" rows; live and replayed logs, including old ones, group identically.
- [ ] Unit-test grouping for single-step, multi-message, question, permission, interrupted and multi-turn transcripts.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: todo-list and showcase finished, collapsed and expanded; multi-turn.

## Comments
