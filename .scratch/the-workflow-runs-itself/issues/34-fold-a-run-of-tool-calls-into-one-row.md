# 34 — Fold a run of tool calls into one row, like the reference

Status: done
Blocked by: none

## What to build

In the maintainer's walkthrough (2026-12-17, `conversation-timeline`, ticket 03), an Implement stint ran dozens of commands between two agent messages. The conversation shows every command as its own row. Each row is collapsed, but together they fill the screen: one 900 px viewport held 14 command rows and almost nothing else. The agent's messages and a pending permission get lost among them.

The reference (pingdotgg/t3code @ f98130d9, adapt under ADR 0026) folds a run of consecutive work entries between two messages into one row:

- A settled run becomes a single `work-toggle` row whose text summarizes the run: the two most significant action groups and a count of the rest. For example "Ran 7 commands, read 3 files and performed 2 other actions". It has the group's icon and a failure mark if the latest tool failed. Clicking it expands the entries in place, and clicking again folds them.
- A run with a single tool entry stays a single ordinary row, labelled with that entry's own label.
- While the agent is working, a `work-live` row shows only the latest in-progress entry of the run, and can be expanded to the whole run.
- A pending approval is never folded away: it stays visible as its own row (see ticket 35).

Port the rendering and grouping, not just the look:

- `packages/client-runtime/src/work-log/presentation.ts`: `summarizeToolGroup`, `toolGroupSummaryKind`, `toolGroupAction` and the helpers they need.
- `apps/web/src/components/chat/MessagesTimeline.logic.ts`: how consecutive work entries are grouped, and the `work-toggle` and `work-live` rows (around lines 2100–2230), including `expandedWorkGroupIds`.
- `apps/web/src/components/chat/TimelineWorkGroupRows.tsx` and `TimelineWorkEntryRow.tsx`: how the rows render.

Our side: `packages/web/src/work-item/timeline/` (`Timeline.tsx`, `rows.ts`, `WorkEntry.tsx`, `LiveProgress.tsx`), which ticket 29 already aligned row by row. Keep ticket 29's "Worked for {duration}" turn header and command display inside an expanded group. Summary copy needs English and Chinese, with plurals.

## Acceptance criteria

- [x] A settled run of two or more tool entries between two messages renders as one row with a summary of its actions and counts. It expands and folds in place, keeps its scroll position like the reference, and is reachable and operable from the keyboard.
- [x] A run with one entry renders as that entry's row.
- [x] While a stint runs, its current run shows only the latest in-progress entry, and can be expanded.
- [x] A failed command in a folded run is visible on the summary row.
- [x] Files adapted from the reference carry the ADR 0026 header.
- [x] Browser specs cover a long run (at least 20 commands) folded to one row at 1440 and 390 px in both languages, expanding and folding, the live row, and a failure. Existing timeline specs are updated only where they asserted one row per command.

## Comments

- 2026-12-17 — Claude: browser specs pass (work-groups, work-rows, live-progress, steps-and-replies, walkthrough-grouping, timeline, conversation, permission-row: 140 of 140). Audited screenshots at 1440 and 390 px in both languages against the reference: one summary row per settled run ("Ran 20 commands" / "执行了 20 条命令") with the failure mark, the live run as one "Running printf" row, entries expanded in place. Changed the toggle from `text-sm` (12 px in our tokens) to the conversation row size (14 px) so it matches the entry rows and the reference. The toggle sits above the entries it expands, so it stays in place on screen; that was checked by eye, not by a spec.
