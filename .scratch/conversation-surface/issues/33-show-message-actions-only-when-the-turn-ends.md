# 33 — Show message actions only when the turn ends

Status: resolved
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03: in the middle of a turn, an intermediate agent message ("我会先用 grilling 和 domain-modeling 技能核对……") shows a copy button and a time (22:49), followed by more work. The developer expects these only at the end.

The reference (`apps/web/src/components/chat/MessagesTimeline.logic.ts`, `showAssistantMeta`) shows the copy button and time on the turn's terminal agent message only, and only once that response is no longer in progress. Intermediate messages carry no footer, whether they sit inside the fold or are live.

Apply the same rule in the live turn and in folded turns. Hover-revealed copy on intermediate messages is not required.

## Acceptance criteria

- [x] Unit tests cover: no footer on intermediate messages; no footer while the turn is running; a footer on the final message after the turn ends; and a footer on an interrupted turn's last message, as the reference does.
- [x] A browser spec checks a live turn with two agent messages: neither shows the footer while the turn runs, and only the last does after it ends.

## Comments

### 2026-12-03 — Codex

Connected assistant footers to completed timeline turns, including interrupted turns. Added a unit check and live-progress browser assertions. Adapted behavior from `apps/web/src/components/chat/MessagesTimeline.logic.ts` at the pinned reference. Browser assertions were not run in this sandbox; verify the complete live transition and folded intermediate message in the coordinator browser.

### 2026-12-03 — Codex (Playwright follow-up)

The external Playwright log showed `Latest fixture message` missing from the collapsed replay because two later messages were appended in the same turn. A fixture-based row test confirms it remains in the turn disclosure, with the terminal message outside. Updated `live-progress.spec.ts` to expand that disclosure and verify the intermediate message has no copy action.

### 2026-12-04 — Coordinator

Verified outside the sandbox. After the final fixes, the full browser suite passed 897 of 899. The two failures were the known motion specs, which pass when run alone. The affected specs then passed 92/92.

I rendered the second walkthrough stint (`4ea1493f…`) read-only in an isolated copy; the screenshots are `cmp/walk37` in the coordinator scratchpad. On it:
- Only the turn's final message shows copy and time.
- Rows are 24 px with a 28 px pitch, and conversation text is 14 px with a 22.75 px line height. These match the live reference measured on the showcase replay: rows 14 px / about 23 px with a 28 px pitch, paragraphs 14 px / 22.75 px, timestamps 12 px / 16 px.
- The plan step reads "已批准：按计划写入文档".

The close-card diff and preview and the unresolved confirmation are covered by the browser specs. The developer will recheck them on the rebuilt app.
