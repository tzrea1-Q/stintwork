# 23 — Give a plan approval the whole conversation

Status: ready-for-agent
Blocked by: 21, 22

## What to build

In the maintainer's second walkthrough (the `conversation-timeline` work item, 2026-12-17), a Spec plan arrived for approval ("按计划写入文档？" / "Write the documents as planned?"). The dock above the composer caps it at about 38% of the window height (`RequestArea.tsx`, under the footer's own `[&:has([data-plan-approval])]:max-h-[80%]` in `Footer.tsx`), and the plan inside scrolls separately again (`max-h-[min(24rem,40dvh)]` in `PlanCard.tsx`). To read the plan, the maintainer had to scroll a small box twice over. A plan is the one request whose whole content needs reading before you decide.

## Acceptance criteria

- [ ] When the current request in the dock is a plan approval, the dock takes the whole height of the conversation pane, above the composer. The header (question, hint, pager) and the action row stay fixed; the plan body is the only scroller, with no nested scroll box. A plan that fits is shown whole, with no scrollbar.
- [ ] A control in the dock header shrinks it back to the current compact size and expands it again. The choice holds for that request; the next plan approval opens expanded again. Revising the plan (the existing revising state) keeps working in both sizes.
- [ ] Other request kinds keep their current sizes. Answering the plan returns the conversation to its normal layout, and the conversation keeps its scroll position.
- [ ] Unit tests cover the expanded and compact states. Browser specs cover a short and a long plan, expanded and compact, at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access (the toggle and scrolling the plan). Apply the [frontend guide](../../../docs/agents/frontend.md).
