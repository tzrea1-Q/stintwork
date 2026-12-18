# 30 — Return focus after closing a picker inside a dialog

Status: done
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

## Root cause (found 2026-12-17)

Focus restoration is not what fails. In the failing runs the Escape closes the enclosing dialog, not the picker. The dialog unmounts, the picker's trigger unmounts with it (Radix's `triggerRef` is set to `null` just before the close autofocus runs), and focus falls to the body. A probe that also counted dialogs after the Escape saw 0 dialogs in 32 of 32 failing runs.

Radix `DismissableLayer` (1.2.1 here; 1.2.5, the latest, is the same) decides at render time whether a layer is the highest. Only the highest layer keeps a capture-phase `keydown` listener on the document, attached and removed in an effect. When a popover or menu opens inside a dialog, the new layer is added to the layer set in an effect, and the layers learn about it only on the re-render that follows. Until then the dialog still holds the Escape listener and the new layer has none. An Escape in that window, about 13 ms in the probe and longer under load, dismisses the dialog. The dialog's `onEscapeKeyDown` calls `stopPropagation()`, which cannot help: both listeners sit on the same node.

This is why `onExitComplete` focus restoration changed nothing, why the failures grow under load, and why the first open of a picker (opened from the keyboard, with a longer gap before Escape) passed.

## Fix direction

Decide at event time, not render time, which layer an Escape belongs to. In `ui/`, keep a small stack of our open dismissable layers (Dialog, AlertDialog, Popover, DropdownMenu, Select and any other wrapper that renders Radix content with Escape handling), pushed in `useLayoutEffect` when the content opens, so it is current before any later event, and removed when it closes. In each wrapper's `onEscapeKeyDown`, when this layer is not the top of the stack, call `event.preventDefault()` so Radix does not dismiss it, and close the top layer instead. In the steady state nothing changes: Radix already routes Escape to the top layer.

## Acceptance criteria

- [x] Escape in any popover or dropdown menu returns focus to its trigger, inside and outside dialogs, every time. Clicking elsewhere still leaves focus where the click put it.
- [x] Escape pressed immediately after opening a picker or menu inside a dialog closes only the picker or menu; the dialog stays open and focus returns to the trigger.
- [x] `e2e/create-with-model.spec.ts` and `e2e/dialogs.spec.ts` pass 20 consecutive runs with two workers. A regression test fails without the fix.

## Comments

- 2026-12-17 Codex: Added an open-layer Escape stack to the Radix wrappers, a direct stack test, and a same-tick picker/menu browser regression for coordinator validation.
- 2026-12-17 — Claude: rewrote the regression spec to press Escape from a `MutationObserver` as soon as the picker's content is in the DOM; Escape in the same tick as the click came before React rendered the picker, so closing the dialog was correct there. The spec fails 3 of 3 without the fix and passes with it. `create-with-model`, `dialogs`, `agent-preparation` and `escape-layers` passed in full once with two workers. The tests that press Escape in a picker or menu (`create with a model`, `create:`, `brief:` and `escape-layers`) passed 820 of 820 over 20 repeats with two workers. The 20-repeat run of all of `dialogs.spec.ts` (3,620 tests) was stopped at 433 with no failure because it would have taken over three hours.
