# 40 — One Ship button with a menu

Status: ready-for-agent
Blocked by: none

## What to build

At Ship the card shows **Merge locally** and **Create pull request** as two buttons with no shared alignment (`packages/web/src/ShipActions.tsx`). They are bare siblings after a paragraph, so they sit out of line with each other and with the rest of the card.

Make them one split button, as the reference does for its Git action (`apps/web/src/components/GitActionsControl.tsx` at pingdotgg/t3code: a primary part, a separator and a chevron that opens a menu aligned to the button's end). Adapt under ADR 0026.

## Acceptance criteria

- [ ] One split button. The primary part is **Create pull request** / `创建拉取请求`. The chevron opens a menu with **Merge locally only** / `仅合入本地`.
- [ ] Choosing the menu item starts the local merge at once, as the old button did. It does not become the new default.
- [ ] If the project has no GitHub remote, the primary part is **Merge locally** and there is no chevron. The server already knows how to read the remote; the snapshot exposes only whether one exists, never its URL.
- [ ] The button sits in the card's action area, at the same end and with the same height, radius and spacing as the primary button of the other docked cards. The two parts read as one control: shared outline, one separator, no gap.
- [ ] The request pager sits in the Ship card's header row, as on the other docked cards. Today "Request 1 of 1" floats above the card.
- [ ] The merge and publish buttons for an open pull request, and the dialogs' buttons, sit in the same action area and line up too.
- [ ] While an action runs, both parts are disabled and the primary part shows progress. The disabled reasons shown today stay.
- [ ] Keyboard: Tab reaches both parts, the menu opens with Enter, Space and Down, Escape closes it and returns focus to the chevron. The chevron has an accessible name in both languages.
- [ ] No overflow or wrapping inside the control at 1440, 768 and 390 px, in English and Chinese, light and dark.
- [ ] The split button is a reusable component under `packages/web/src/ui/`, with tests.
