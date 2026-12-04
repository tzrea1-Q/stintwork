# 31 — Make the stage-close action prominent

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. When the agent waits and the stage can close, the close card rests as a thin bordered strip above the composer ("准备结束澄清？ · 批准并进入规格 ›"). It reads like a request row, the primary action is easy to miss, and the strip sits in the same visual slot as transient requests.

Changes:
- When the stage can close, show the close card above the composer as a clearly primary card: one line naming the stage outcome, the agent's suggested next step (from the handoff when it is available), and a primary button "批准并进入规格" / "Approve and move to Spec" that is visible without expanding.
- The card can still expand to its current contents (handoff, memory checklist, Unresolved items, progress). The one-click flow from ticket 17 stays unchanged.
- When questions or plans are pending at the same time, they come first. The close card stays visible beneath them as a compact row with the primary button.
- Keep focus order and the keyboard path. The composer remains usable for replies.

## Acceptance criteria

- [ ] At 1440, 1024, 768 and 390 px in en and zh-CN, the primary button is visible without expanding and without scrolling the conversation. The layout check passes.
- [ ] Unit tests and browser specs cover the resting card, the stacked state with a pending question, and the expanded flow.

## Comments
