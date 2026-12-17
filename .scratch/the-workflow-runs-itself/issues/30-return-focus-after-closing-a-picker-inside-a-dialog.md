# 30 — Return focus after closing a picker inside a dialog

Status: ready-for-agent
Blocked by: none

## What to build

Closing a popover or dropdown menu with Escape, while it is open inside a dialog, sometimes leaves keyboard focus on the page body instead of returning it to the button that opened it. A keyboard user then has to tab from the start of the page again. It happens on `main` too (`cc1ff8d`); CI did not catch it.

Measured on 2026-12-17 in `e2e/create-with-model.spec.ts`. The test opens the Model picker in the New work item dialog, presses Escape in its search box, and expects focus on the Model button:

- 12 cases with two workers: focus was on `BODY` in 8 runs and on the Model button in 4. A single case run alone fails about one time in three.
- When it fails, a trace of `focusin`, `focusout` and `HTMLElement.prototype.focus` shows only the search input losing focus. No `focus()` call follows, from Radix or anyone else. The popover content is gone from the DOM afterwards.
- When it passes, the same trace shows Radix's `onCloseAutoFocus` calling `focus()` on the Model button.
- `e2e/dialogs.spec.ts` fails the same way for the Permission level dropdown in the brief dialog (line ~668).
- `e2e/agent-preparation.spec.ts` (Model picker in the Brief preview dialog, line ~233) passes 98/98 alone but failed 45 cases in a full-suite run, at the same Escape-then-focus assertion.

So in the failing case, Radix's close autofocus never runs. A first fix restored focus from `AnimatePresence`'s `onExitComplete` in `ui/Popover.tsx`, `ui/DropdownMenu.tsx` and `ui/Dialog.tsx`. It passed its unit tests but changed nothing in the browser and was reverted. Find out why the close autofocus is skipped. Candidates:

- The wrappers render Radix content with `forceMount` inside `AnimatePresence`, so the `FocusScope` may unmount on a path that never dispatches its unmount event.
- The outer dialog's focus scope may interfere.

## Acceptance criteria

- [ ] Escape in any popover or dropdown menu returns focus to its trigger, inside and outside dialogs, every time. Clicking elsewhere still leaves focus where the click put it.
- [ ] `e2e/create-with-model.spec.ts` and `e2e/dialogs.spec.ts` pass 20 consecutive runs with two workers. A regression test fails without the fix.

## Comments
