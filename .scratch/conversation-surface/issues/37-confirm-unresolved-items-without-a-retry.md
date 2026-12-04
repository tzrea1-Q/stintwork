# 37 — Confirm unresolved items without a retry

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03. After they clicked "批准并进入规格", the agent ran its finishing turn and then the flow stopped. It showed "未解决事项: 产品问题均已澄清，Clarify 阶段仍待开发者批准。" with the checkbox "我已阅读这些事项，本阶段无需回答". The developer had to tick it and press Retry to finish. The one-click approval (ticket 17) became three steps, presented like a failure, and the listed item was not actually unresolved.

Changes:
1. **Handoff instruction.** In the stage-close instruction, define Unresolved as questions the developer must answer before the next stage starts. When there are none, the field must be empty. Status notes such as "awaiting approval" do not belong there. The server treats an empty field, or a field that only says there is nothing (for example "无", "none", "n/a"), as no unresolved items. Keep the list of such phrases small and explicit, and add tests for it.
2. **Confirmation as a step.** When real unresolved items appear after the finishing turn, the progress pauses on a clearly labelled step: "确认未解决事项". The items are listed, with a primary button "已阅读，继续批准" / "Confirm and approve" that resumes the remaining steps (checkpoint, memory decisions, approval). It must not look like a failure, and there is no separate checkbox-plus-Retry.
3. **Ask up front when possible.** When the card already knows unresolved items from the stint's latest handoff before the click, show them with the confirmation in the card, so that one click completes the flow.

## Acceptance criteria

- [ ] Server tests cover empty and "nothing" phrasing, which do not pause, and real items, which pause, then resume after confirmation and complete exactly once.
- [ ] Unit tests and a browser spec cover the paused step with its primary button, and the one-click path when nothing is unresolved, in en and zh-CN.

## Comments
