# 15 — Keep the Review panel in place while scrolling

Status: ready-for-agent
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), scrolling to the end of the diff in the Review dialog passed the scroll on to the dialog, which was about 8,000 px tall because the findings column has no height bound. The dialog scrolled 7,384 px into blank space. In the same dialog, the "Findings" heading overlaps the risky-files card, and that card says no risky files are on the branch while also telling the developer to remove them.

## Acceptance criteria

- [ ] The Review dialog never scrolls as a whole on wide screens: the diff and the findings column each scroll inside a height-bounded area, and reaching the end of one does not scroll anything else. On narrow screens the dialog stacks with one scroll container. A browser test scrolls the diff and the findings to their ends with the wheel and asserts the header and both columns stay visible.
- [ ] Headings and cards in the Review dialog do not overlap at any tested width. The risky-files card shows the removal instruction only when risky files exist.
- [ ] Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
