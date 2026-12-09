# 37 — Confirm unresolved items without a retry

Status: resolved
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03. After they clicked "批准并进入规格", the agent ran its finishing turn and then the flow stopped. It showed "未解决事项: 产品问题均已澄清，Clarify 阶段仍待开发者批准。" with the checkbox "我已阅读这些事项，本阶段无需回答". The developer had to tick it and press Retry to finish. The one-click approval (ticket 17) became three steps, presented like a failure, and the listed item was not actually unresolved.

Changes:
1. **Handoff instruction.** In the stage-close instruction, define Unresolved as questions the developer must answer before the next stage starts. When there are none, the field must be empty. Status notes such as "awaiting approval" do not belong there. The server treats an empty field, or a field that only says there is nothing (for example "无", "none", "n/a"), as no unresolved items. Keep the list of such phrases small and explicit, and add tests for it.
2. **Confirmation as a step.** When real unresolved items appear after the finishing turn, the progress pauses on a clearly labelled step: "确认未解决事项". The items are listed, with a primary button "已阅读，继续批准" / "Confirm and approve" that resumes the remaining steps (checkpoint, memory decisions, approval). It must not look like a failure, and there is no separate checkbox-plus-Retry.
3. **Ask up front when possible.** When the card already knows unresolved items from the stint's latest handoff before the click, show them with the confirmation in the card, so that one click completes the flow.

## Acceptance criteria

- [x] Server tests cover empty and "nothing" phrasing, which do not pause, and real items, which pause, then resume after confirmation and complete exactly once.
- [x] Unit tests and a browser spec cover the paused step with its primary button, and the one-click path when nothing is unresolved, in en and zh-CN.

## Comments

### 2026-12-03 — Codex

Defined unresolved questions in the stage-close and handoff instructions, accepted empty handoff sections, recognized explicit no-item phrases and the observed walkthrough status note, and changed confirmation to a primary action. Core, agent and web focused checks passed; server close-stage checks were rerun. Further coverage is needed for both locales and newly changed unresolved text after an earlier confirmation. Finish itself creates the checkpoint before confirmation.

### 2026-12-03 — Codex (continued)

Confirmation now sends the exact unresolved text; a different finishing handoff pauses again instead of using the earlier confirmation. Added server mismatch/resume coverage and a card test for confirming changed text; existing close-stage idempotence checks also ran. Updated `conversation-gate.spec.ts`, `conversation-memory.spec.ts`, `close-stage.spec.ts`, and `feature-styling.spec.ts`. Browser checks remain for the coordinator.

### 2026-12-03 — Codex (Playwright follow-up)

The external Playwright log showed stale expectations for the exact confirmed unresolved text and the primary action label. Updated the affected specs: the finishing handoff text remains part of the confirmation payload, and the sticky primary action is `Confirm and approve` when confirmation is needed.

### 2026-12-04 — Coordinator

Verified outside the sandbox. After the final fixes, the full browser suite passed 897 of 899. The two failures were the known motion specs, which pass when run alone. The affected specs then passed 92/92.

I rendered the second walkthrough stint (`4ea1493f…`) read-only in an isolated copy; the screenshots are `cmp/walk37` in the coordinator scratchpad. On it:
- Only the turn's final message shows copy and time.
- Rows are 24 px with a 28 px pitch, and conversation text is 14 px with a 22.75 px line height. These match the live reference measured on the showcase replay: rows 14 px / about 23 px with a 28 px pitch, paragraphs 14 px / 22.75 px, timestamps 12 px / 16 px.
- The plan step reads "已批准：按计划写入文档".

The close-card diff and preview and the unresolved confirmation are covered by the browser specs. The developer will recheck them on the rebuilt app.
