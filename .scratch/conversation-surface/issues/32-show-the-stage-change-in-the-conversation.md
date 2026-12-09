# 32 — Show the stage change in the conversation

Status: resolved
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. After Clarify was approved, the work item moved to Spec. The conversation shows this only as a muted line ("已批准 澄清 → 规格"), and the header chip changes quietly. The footer still offers the same "开始 Stint" button, so nothing tells the developer that the next stint is a different kind of work.

Changes:
- After a gate approval, show a stage divider in the conversation: the new stage's name as a heading, what the stage produces (from the workflow definition, for example "编写规格：spec.md 与 tickets"), and the approval reference (who, when, commit). The earlier stage's stints stay above it.
- Make the footer's start action stage-specific, for example "开始规格 Stint" / "Start Spec stint", with the stage's agent. Show one line under it describing what that stint will do, and offer the brief preview. Use the same wording on the board and in Needs you.
- The header stage chip briefly highlights when the stage changes while the work item is open, and its title names the stage.

This is the M22 presentation of a manual stage change. M23 replaces the manual start with automatic gate cards, and should reuse the divider.

## Acceptance criteria

- [x] Unit tests cover the divider content, the stage-specific start label for each stage of the Feature workflow, and the wording on the board and in Needs you.
- [x] A browser spec approves a Clarify gate in a fixture and observes the divider and the "开始规格 Stint" action in en and zh-CN at 1440 and 390 px.

## Comments

### 2026-12-03 — Codex

The approval divider names the next stage, describes its output and includes the approval author, time and commit. Stage-start controls name the stage, agent and purpose, and Needs you offers the same next-stage wording after approval. The open header briefly highlights a changed stage, respecting reduced motion. Added stage-label and Needs you unit coverage and a Clarify-to-Spec browser case at 1440 and 390 px in English and Chinese. The web suite passed 1,255 tests; typecheck, lint, format:check and Playwright discovery passed. Browser execution remains for the coordinator.

### 2026-12-03 — Codex follow-up

Removed repeated empty-state start copy; the shared stage action and Needs you now show the agent and stage output once. The stage divider uses a centered chip and full-width rules, with its description and approval reference below. Affected web tests passed (132), as did the layout-check unit test, typecheck, lint and format:check. Playwright discovery passed for `conversation.spec.ts` and `conversation-gate.spec.ts`; their browser layout checks and light/dark screenshots at 1440 and 390 px remain for the coordinator outside the sandbox.

### 2026-12-03 — Coordinator

Verified on the real walkthrough stint at 1440 light and 390 dark (`cmp/walk32b` in the coordinator scratchpad):
- The divider has a centred "规格" chip between rules, with "编写规格和工单。" and the approval reference beneath.
- The footer reads "开始规格 Stint", followed by "Codex · 编写规格和工单。".

The empty-state duplicate found in the full browser run is fixed, and `conversation.spec.ts`, `conversation-gate.spec.ts` and `conversation-start.spec.ts` pass 76/76. In the earlier full run, the six other failures passed on rerun. I also fixed two non-null-assertion lint warnings, in `NeedsYouQueue.tsx` (a missing stage now falls back to its id) and in `CloseStageCard.test.tsx`.
