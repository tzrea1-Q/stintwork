# 52 — Open review has one place

Status: resolved
Blocked by: none

## What to build

While the checks of a fix run, "Open review" sits directly under the composer, at its left edge, with no gap and in the primary style. It looks like a stray part, and the primary style asks for attention that nothing needs yet. It also moves: while an agent runs it is in the "More actions" menu, and between stints it returns to the footer.

In the conversation, give it one fixed place: the header, next to "Work item details".

## Acceptance criteria

- [x] In the conversation, the header shows "Open review" as a secondary button directly before "Work item details" whenever the work item has a worktree and has not shipped, whether or not a stint is running.
- [x] The conversation footer no longer shows "Open review", and leaves no empty space where it was.
- [x] Below the `sm` breakpoint the header has no room for it, so it is in the "More actions" menu there. It is never in both places.
- [x] Closing the Review overlay returns focus to the control that opened it.
- [x] The gate card keeps its own "Open review" beside an unmet condition, because that one goes to the item that needs a decision.
- [x] The work item drawer without a conversation keeps its footer button.
- [x] Unit tests and browser specs in both languages at 1440 and 390 px.

## Comments

- Implementation and unit tests completed. Browser specs cover English and Chinese at 1440 and 390 px, including running stints, running checks and focus return. Browser and socket tests were not run in this environment; coordinator browser review remains pending.
