# 40 — One Ship button with a menu

Status: done
Blocked by: none

## What to build

At Ship the card shows **Merge locally** and **Create pull request** as two buttons with no shared alignment (`packages/web/src/ShipActions.tsx`). They are bare siblings after a paragraph, so they sit out of line with each other and with the rest of the card.

Make them one split button, as the reference does for its Git action (`apps/web/src/components/GitActionsControl.tsx` at pingdotgg/t3code: a primary part, a separator and a chevron that opens a menu aligned to the button's end). Adapt under ADR 0026.

## Acceptance criteria

- [x] One split button. The primary part is **Create pull request** / `创建拉取请求`. The chevron opens a menu with **Merge locally only** / `仅合入本地`.
- [x] Choosing the menu item starts the local merge at once, as the old button did. It does not become the new default.
- [x] If the project has no GitHub remote, the primary part is **Merge locally** and there is no chevron. The server already knows how to read the remote; the snapshot exposes only whether one exists, never its URL.
- [x] The button sits in the card's action area, at the same end and with the same height, radius and spacing as the primary button of the other docked cards. The two parts read as one control: shared outline, one separator, no gap.
- [x] The request pager sits in the Ship card's header row, as on the other docked cards. Today "Request 1 of 1" floats above the card.
- [x] The merge and publish buttons for an open pull request, and the dialogs' buttons, sit in the same action area and line up too.
- [x] While an action runs, both parts are disabled and the primary part shows progress. The disabled reasons shown today stay.
- [x] Keyboard: Tab reaches both parts, the menu opens with Enter, Space and Down, Escape closes it and returns focus to the chevron. The chevron has an accessible name in both languages.
- [x] No overflow or wrapping inside the control at 1440, 768 and 390 px, in English and Chinese, light and dark.
- [x] The split button is a reusable component under `packages/web/src/ui/`, with tests.

## Comments

2026-12-21 Codex: The developer reports all 254 browser specs for tickets 39 and 40 passed, including the Ship layout cases.

2026-12-21 Codex: Added Ship split-button layout assertions and closed/open menu screenshots at the requested widths and languages. Web typecheck and Biome on changed code files passed. Browser cases and screenshots were not run; layout, alignment and complete keyboard acceptance remain unchecked. The split button currently uses the default md size while CloseStageCard primary buttons use sm, so matching height needs verification and correction.

2026-12-21 Codex: Matched Ship primary controls to the Close Stage sm size and added keyboard tests for Enter, Space, Down and Escape focus return. The focused web suite passed (76 files, 705 tests); web typecheck and Biome passed. Browser layout assertions and screenshots remain for the developer to run, so the layout criteria remain unchecked.

Claude: 2026-12-21 — Verified in the browser at 1440, 1024, 768 and 390 in both languages and schemes. The explanation now describes the pull request; the local merge is explained in its menu item.
