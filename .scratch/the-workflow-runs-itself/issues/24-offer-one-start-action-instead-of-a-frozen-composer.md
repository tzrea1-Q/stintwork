# 24 — Offer one start action instead of a frozen composer

Status: resolved
Blocked by: 20, 23

## What to build

In the maintainer's second walkthrough (2026-12-17), a work item waiting for its next stage to be started by hand (`export-conversation`, Spec stage, no stint running) ended its conversation like this:

- a disabled composer reading "Stint 开始后即可回复。", still showing the model and permission controls;
- below it, a small primary "开始规格 Stint" button and a secondary "打开审查" button side by side;
- a small caption "Codex · 编写规格和工单。", which repeats the stage divider just above it ("规格 / 编写规格和工单。").

The composer cannot be used, so it only takes space. Two buttons make the developer choose between them when only one moves the work on. The caption floats under the buttons and the controls sit loosely under the composer, which looks unfinished.

## Acceptance criteria

- [x] When no stint is running and the footer would show only the stage start or the next-ticket start (no pending request, gate, paused sequence or next start in progress), the disabled composer is not shown. In its place, at the composer's width and position, one card shows what starts next and one primary button. For example: "下一步 · 规格", then "Codex · 编写规格和工单。", then "开始规格 Stint" (for a ticket: the ticket number and title, then "开始工单 Stint"). At 390 px the button spans the card's width below the text.
- [x] The button opens the existing start preview, where the model and permission mode are chosen as today (ticket 20). Nothing starts without the preview.
- [x] "Open Review" is no longer in the footer in this state; it stays in the header's "…" menu, which already has it. The stage description is not repeated under the button.
- [x] Every other footer state keeps its current composer and actions: a running stint, pending requests, gates, paused sequences and automatic next starts.
- [x] Unit tests cover which states show the start card. Browser specs cover the stage start and the next-ticket start at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Update the existing specs that expect the frozen composer or the footer "Open Review" in this state. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-17 — Codex: Implemented the start card and state coverage. Package build, web typecheck, all 1,535 web unit tests, Biome formatting and lint passed (14 existing warnings, 9 infos). Added the browser matrix and keyboard checks for coordinator execution; Playwright and visual review were not run in the sandbox. The width and browser acceptance criteria remain open pending that review.
- 2026-12-17 — Claude: gave the start card the composer's padding and corner radius. Checked outside the sandbox: web unit tests pass; the full browser suite ran 1,549 passed and 2 failed, both flaky (`approvals` stacked plan at 390x844 passed 4 of 4 alone; `motion-board` continuity at 1440 passed 3 of 3 with one worker); `start-card` and `conversation` 68 pass after the padding change; lint at 14 warnings, 9 infos. Screenshots reviewed for the stage and ticket start in zh-CN and en at 1440 and 390, light and dark.
