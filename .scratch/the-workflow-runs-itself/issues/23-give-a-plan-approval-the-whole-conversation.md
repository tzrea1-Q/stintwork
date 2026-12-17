# 23 — Give a plan approval the whole conversation

Status: resolved
Blocked by: 21, 22

## What to build

In the maintainer's second walkthrough (the `conversation-timeline` work item, 2026-12-17), a Spec plan arrived for approval ("按计划写入文档？" / "Write the documents as planned?"). The dock above the composer caps it at about 38% of the window height (`RequestArea.tsx`, under the footer's own `[&:has([data-plan-approval])]:max-h-[80%]` in `Footer.tsx`), and the plan inside scrolls separately again (`max-h-[min(24rem,40dvh)]` in `PlanCard.tsx`). To read the plan, the maintainer had to scroll a small box twice over. A plan is the one request whose whole content needs reading before you decide.

## Acceptance criteria

- [x] When the current request in the dock is a plan approval, the dock grows with its content up to the whole height of the conversation pane, above the composer. The header (question, hint, pager) and the action row stay fixed; the plan body is the only scroller, with no nested scroll box. A plan that fits is shown whole, with no scrollbar.
- [x] A control in the dock header shrinks it back to the current compact size and expands it again. The choice holds for that request; the next plan approval opens expanded again. Revising the plan (the existing revising state) keeps working in both sizes.
- [x] Other request kinds keep their current sizes. Answering the plan returns the conversation to its normal layout, and the conversation keeps its scroll position.
- [x] Unit tests cover the expanded and compact states. Browser specs cover a short and a long plan, expanded and compact, at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access (the toggle and scrolling the plan). Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-17 — Codex: Implemented the expanded and compact plan dock, per-request size, localized keyboard-accessible toggle, and a single focusable plan scroller. Web unit tests passed (1,518 tests; focused request tests 82); package build, lint (14 warnings, 9 infos), Biome format and git diff --check passed. Added the browser matrix and screenshots; Playwright and coordinator visual review remain pending as requested. A separate web typecheck reports an existing error in e2e/answered-questions.spec.ts:87 (unsupported selector option).

- 2026-12-17 — Codex: Coordinator browser run found composer overflow, inaccessible stacked controls, clipping and a language fixture error; reworked the footer sizing, restored the stacked Requests scroller, hid a zero-height timeline without unmounting it, and fixed the language fixture. Focused web tests passed (130), as did the package build, typecheck, Biome format and lint (14 warnings, 9 infos). Browser rerun and visual review remain pending.
- 2026-12-17 — Claude: checked outside the sandbox. Web unit tests 1,519 pass; browser `plan-approval-size`, `approvals`, `questions`, `request-dock` and `answered-questions` 251 pass; lint at 14 warnings, 9 infos. Screenshots reviewed for short and long plans, expanded and compact, in zh-CN and en at 1440 and 390, light and dark. The first round had pushed the composer out of view and stretched a short plan to full height; the dock now grows with the plan up to the space above the composer.
