# 15 — Keep the Review panel in place while scrolling

Status: resolved
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), scrolling to the end of the diff in the Review dialog passed the scroll on to the dialog, which was about 8,000 px tall because the findings column has no height bound. The dialog scrolled 7,384 px into blank space. In the same dialog, the "Findings" heading overlaps the risky-files card, and that card says no risky files are on the branch while also telling the developer to remove them.

## Acceptance criteria

- [x] The Review dialog never scrolls as a whole on wide screens: the diff and the findings column each scroll inside a height-bounded area, and reaching the end of one does not scroll anything else. On narrow screens the dialog stacks with one scroll container. A browser test scrolls the diff and the findings to their ends with the wheel and asserts the header and both columns stay visible.
- [x] Headings and cards in the Review dialog do not overlap at any tested width. The risky-files card shows the removal instruction only when risky files exist.
- [x] Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-14 — Claude: Implemented by Codex (`6b344b0`, formatted in `456e693`) and verified outside the sandbox.
- The Review dialog no longer scrolls itself; its grid rows are bounded, and the files list, diff and evidence column each scroll inside their own area with `overscroll-behavior: contain`.
- The risky-files card heading was the gate condition "No risky files on the branch" even with risky files listed. I changed it to the neutral "Risky files on the branch", with a warning icon only when there are risky files, and the removal instruction appears only then.
- Checks: `dialogs.spec.ts` `review keeps scrolling inside its panes` (14 cases, after fixing the spec's invalid risky-path blob), the whole `dialogs`, `review-close-stage`, `review-fix` and `review-round` specs (226 cases), `ReviewOverlay` and `GateView` unit tests. Screenshots reviewed at 1440 px (zh-CN light and dark) and 390 px.
