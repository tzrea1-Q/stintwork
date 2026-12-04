# 32 — Show the stage change in the conversation

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. After Clarify was approved, the work item moved to Spec. The conversation shows this only as a muted line ("已批准 澄清 → 规格"), and the header chip changes quietly. The footer still offers the same "开始 Stint" button, so nothing tells the developer that the next stint is a different kind of work.

Changes:
- After a gate approval, show a stage divider in the conversation: the new stage's name as a heading, what the stage produces (from the workflow definition, for example "编写规格：spec.md 与 tickets"), and the approval reference (who, when, commit). The earlier stage's stints stay above it.
- Make the footer's start action stage-specific, for example "开始规格 Stint" / "Start Spec stint", with the stage's agent. Show one line under it describing what that stint will do, and offer the brief preview. Use the same wording on the board and in Needs you.
- The header stage chip briefly highlights when the stage changes while the work item is open, and its title names the stage.

This is the M22 presentation of a manual stage change. M23 replaces the manual start with automatic gate cards, and should reuse the divider.

## Acceptance criteria

- [ ] Unit tests cover the divider content, the stage-specific start label for each stage of the Feature workflow, and the wording on the board and in Needs you.
- [ ] A browser spec approves a Clarify gate in a fixture and observes the divider and the "开始规格 Stint" action in en and zh-CN at 1440 and 390 px.

## Comments
