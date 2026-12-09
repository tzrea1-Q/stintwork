# 34 — Give conversation rows the reference rhythm

Status: resolved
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

- [x] A browser spec measures row pitch and the gaps listed above at 1440 px and asserts them within ±2 px of the reference values recorded in this ticket's Comments.
- [x] The coordinator compares the same replay side by side and records the result.

## Comments

### 2026-12-03 — Codex

Source inspection at the pinned reference: `TimelineWorkGroupRows.tsx` uses `min-h-6` (24 px), `text-sm` (14 px), and `leading-relaxed` (1.625, or 22.75 px); its duration row uses `h-6`. `MessagesTimeline.tsx` has a `gap-1.5` content lane (6 px); `TimelineAssistantRows.tsx` wraps rows in `px-1 py-0.5` (4 px horizontal, 2 px vertical). `TimelineUserMessageRow.tsx` uses `gap-1` (4 px) and its footer uses `mt-1.5` (6 px). These are source-derived values under Tailwind defaults, not computed replay measurements: nested row pitch and actual block/message gaps still require the coordinator's live measurement. No layout changes or browser measurement test have been completed.

### 2026-12-03 — Codex (continued)

No coordinator computed measurements had been added when this was implemented. Centralized source-derived values in `tokens.css`: 24 px minimum row height, 14 px font, 1.625 line height, 4 px expanded-row gap (28 px pitch for a minimum-height row), 6 px timeline gap, and 2 px message vertical padding. Updated `walkthrough-grouping.spec.ts` to check those values at 1440 and 390 px; it was not run here. Coordinator replay measurement and side-by-side acceptance remain necessary.

### 2026-12-03 — Codex (Playwright follow-up)

Coordinator measurements, showcase replay at 1440 px: work and summary text 14 px, line height about 23 px, row pitch 28 px; assistant paragraphs 14 px with 22.75 px line height; list-item pitch about 27 px; timestamps 12 px with 16 px line height. Existing row tokens match (24 px minimum height plus 4 px gap; 14 px and 1.625 line height). Added a 4 px list-item gap and explicit 16 px timestamp line height; `markdown-message.spec.ts` now checks paragraph, list and timestamp metrics. Browser measurements still require the coordinator to run the updated spec.

### 2026-12-04 — Codex (conversation type scale)

The external Markdown run found that the shared `text-sm` token is 12 px, not the reference 14 px. Conversation agent Markdown, developer bubbles and the brief bubble now use `text-base` (14 px); inline code uses `text-sm` (12 px). Timeline step and thought labels use the 14 px row token, while timestamps use `text-sm leading-4` (12 px / 16 px). The conversation Markdown keeps `leading-relaxed` (14 × 1.625 = 22.75 px) and the 4 px list gap (26.75 px single-line pitch). These computed values remain subject to the outside-sandbox Playwright check. Shared Markdown and the global type scale are unchanged.

### 2026-12-04 — Codex (row height follow-up)

The outside-sandbox run measured a 26.75 px expanded step summary: its 22.75 px line had 2 px vertical padding on each side. Removed vertical padding from work, summary and question rows, and from the working indicator wrapper; kept the focus outline. The intended single-line height is 24 px with a 4 px gap, giving 28 px pitch. The browser rhythm check now asserts 28 px directly and remains to be rerun outside the sandbox.

### 2026-12-04 — Coordinator

Verified outside the sandbox. After the final fixes, the full browser suite passed 897 of 899. The two failures were the known motion specs, which pass when run alone. The affected specs then passed 92/92.

I rendered the second walkthrough stint (`4ea1493f…`) read-only in an isolated copy; the screenshots are `cmp/walk37` in the coordinator scratchpad. On it:
- Only the turn's final message shows copy and time.
- Rows are 24 px with a 28 px pitch, and conversation text is 14 px with a 22.75 px line height. These match the live reference measured on the showcase replay: rows 14 px / about 23 px with a 28 px pitch, paragraphs 14 px / 22.75 px, timestamps 12 px / 16 px.
- The plan step reads "已批准：按计划写入文档".

The close-card diff and preview and the unresolved confirmation are covered by the browser specs. The developer will recheck them on the rebuilt app.
