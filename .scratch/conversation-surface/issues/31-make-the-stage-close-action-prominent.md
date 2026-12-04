# 31 — Make the stage-close action prominent

Status: resolved
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. When the agent waits and the stage can close, the close card rests as a thin bordered strip above the composer ("准备结束澄清？ · 批准并进入规格 ›"). It reads like a request row, the primary action is easy to miss, and the strip sits in the same visual slot as transient requests.

Changes:
- When the stage can close, show the close card above the composer as a clearly primary card: one line naming the stage outcome, the agent's suggested next step (from the handoff when it is available), and a primary button "批准并进入规格" / "Approve and move to Spec" that is visible without expanding.
- The card can still expand to its current contents (handoff, memory checklist, Unresolved items, progress). The one-click flow from ticket 17 stays unchanged.
- When questions or plans are pending at the same time, they come first. The close card stays visible beneath them as a compact row with the primary button.
- Keep focus order and the keyboard path. The composer remains usable for replies.

## Acceptance criteria

- [x] At 1440, 1024, 768 and 390 px in en and zh-CN, the primary button is visible without expanding and without scrolling the conversation. The layout check passes.
- [x] Unit tests and browser specs cover the resting card, the stacked state with a pending question, and the expanded flow.

## Comments

### 2026-12-03 — Codex

The resting close card shows its stage outcome, suggested handoff next step and a visible primary action. The primary action loads a preview and proceeds only when it has no blockers, unresolved items or proposals; otherwise it opens the existing checklist. The close card remains visible below a pending question or plan, and blocker links retain their existing focus targets. Added unit coverage for the compact approval and stacked question, and browser cases across the requested widths and languages. The web suite passed 1,255 tests; typecheck, lint, format:check and Playwright discovery passed. Browser execution remains for the coordinator.

### 2026-12-03 — Coordinator

Captured the resting card at 1440 and 390 px in zh-CN (`cmp/close31` in the coordinator scratchpad). "准备结束澄清？" sits beside a primary "批准并进入规格" button, visible without expanding and without scrolling. The `close-stage.spec.ts` variants and the stacked question case pass.
