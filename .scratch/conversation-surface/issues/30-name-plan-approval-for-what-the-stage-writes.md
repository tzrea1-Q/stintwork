# 30 — Name plan approval for what the stage writes

Status: resolved
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. At the end of Clarify, Codex, running in plan mode, proposed a plan and asked permission to leave plan mode ("Implement this plan?"). The plan card's primary button reads "实施" ("Implement"), which suggests that development starts now. In Clarify and Spec, accepting only lets the agent write the stage's documents (here `GLOSSARY.md` and an ADR) in the work item's worktree.

Changes:
- Make the plan card's accept label stage-aware. In document stages (Clarify, Spec and any stage without code changes), say what will happen, for example "按计划写入文档" / "Write the documents", with one sentence below naming the stage and stating that nothing is implemented or merged. In Implement, keep "实施" / "Implement".
- Show the agent's own option text, such as "Yes, implement this plan", as secondary detail, not as the primary label.
- After acceptance, render the accepted plan as a collapsed plan card ("计划 · 已接受") with its title, as the reference does with its proposed-plan rows. It should no longer render as a full-width Markdown message with an H1 inside the folded turn.

## Acceptance criteria

- [x] Unit tests cover the label for each stage kind, the agent option shown as detail, and the accepted plan rendering as a collapsed card.
- [x] A browser spec shows the Clarify label and the Implement label in en and zh-CN.

## Comments

### 2026-12-03 — Codex

Plan approval uses a document-writing label and stage explanation for non-implementation stages, retains Implement for implementation, and shows the agent's option text as secondary detail. An accepted plan message becomes a collapsed plan record with its title. Unit coverage includes Clarify, Spec, Tickets and Implement, the agent option and accepted-plan disclosure. `questions.spec.ts` adds English and Chinese stage-label cases. The web suite passed 1,255 tests; typecheck, lint, format:check and Playwright discovery passed. Browser execution remains for the coordinator.

### 2026-12-03 — Coordinator

Verified on the real walkthrough stint: the accepted plan renders as the collapsed row "计划 · 已接受 · 已交付工作项归档" instead of an H1 Markdown block. The browser specs for the stage-aware label pass in en and zh-CN.
