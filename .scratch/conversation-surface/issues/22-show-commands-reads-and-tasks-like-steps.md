# 22 — Show commands, reads and tasks as the reference does

Status: ready-for-agent
Blocked by: 21

## What to build

In the comparison the reference row for a command shows the command itself, with a terminal icon, and expands to its output. Reads group as "Read 2 files" with one row per file, and Tasks expands to a compact list. Stintwork shows "Ran 1 command ›" without the command, groups reads as "Read 2 items", and expands Tasks into a large grey card with "High priority" and English "completed" badges on every item.

Port the rendering from `apps/web/src/components/chat/TimelineWorkEntryRow.tsx` with `.logic.ts`, `ShellCommandBlock.tsx`, `CommandOutputPanel.tsx`, `TimelineToolActivityIcon.tsx`, `TimelineWorkGroupRows.tsx` and `ThreadDetailsTasks.tsx`. Command rows show the command, truncated to one line, with the full command and output in the expansion. Read and edit rows name their files, with diff statistics on edits. Tasks show a compact checklist with localized status, and priority only when it is not uniform. Keep the command/path-only raw-input boundary.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Command rows show the command; reads and edits name files; Tasks is a compact, localized checklist; everything else in each row matches the reference rows.
- [ ] Unit-test each tool kind's row and expansion.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: command-output, todo-list and showcase expanded.

## Comments
