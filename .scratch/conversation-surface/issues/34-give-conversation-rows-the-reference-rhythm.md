# 34 — Give conversation rows the reference rhythm

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03: grouping helped, but the rows (summary rows, steps, question rows) and the gaps between groups and messages are still too tight, so the conversation looks crowded.

The coordinator measured both at 1440 px:
- Stintwork's work rows sit about 21 px apart, with 12–13 px text.
- The reference's work rows (`TimelineWorkGroupRows.tsx`, `min-h-6` with `text-sm leading-relaxed`) sit about 28 px apart, with 14 px text. Messages and work blocks are also separated by more space (see `cmp/t3/showcase-1440-light-17-expanded.png` in the coordinator scratchpad).

Measure the reference's computed sizes in the replay (`showcase` and `command-output`, expanded and nested) and match them:
- the row min-height and line height of work rows and summary rows;
- the font size of row labels;
- the vertical gap between consecutive work rows, between a work block and a message, and between messages;
- the spacing inside an expanded group.

Use Variant D tokens. Check 390 px too.

## Acceptance criteria

- [ ] A browser spec measures row pitch and the gaps listed above at 1440 px and asserts them within ±2 px of the reference values recorded in this ticket's Comments.
- [ ] The coordinator compares the same replay side by side and records the result.

## Comments
