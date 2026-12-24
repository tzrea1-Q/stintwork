# 43 — No second button under shipped cards

Status: done
Blocked by: none

## What to build

In the Pipeline's Shipped section, every card of a work item whose milestone has shipped has a **Mark shipped** link below it (`packages/web/src/board/ShippedLane.tsx`). The link only opens the work item, which clicking the card already does, and its label promises something else. With twenty such cards it is the most repeated thing on the page.

Remove it. The real action stays in the work item's `…` menu.

## Acceptance criteria

- [x] Cards in the Shipped section have no button below them, and the grid's spacing matches the rows of merged work items.
- [x] Clicking the card still opens the work item, and **Mark shipped** is still in its `…` menu for the same work items as today.

## Comments

2026-12-21 Claude: The board specs pass at every width; the cards now sit in the same grid as the merged ones.
