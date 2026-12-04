# 30 — Name plan approval for what the stage writes

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03. At the end of Clarify, Codex, running in plan mode, proposed a plan and asked permission to leave plan mode ("Implement this plan?"). The plan card's primary button reads "实施" ("Implement"), which suggests that development starts now. In Clarify and Spec, accepting only lets the agent write the stage's documents (here `GLOSSARY.md` and an ADR) in the work item's worktree.

Changes:
- Make the plan card's accept label stage-aware. In document stages (Clarify, Spec and any stage without code changes), say what will happen, for example "按计划写入文档" / "Write the documents", with one sentence below naming the stage and stating that nothing is implemented or merged. In Implement, keep "实施" / "Implement".
- Show the agent's own option text, such as "Yes, implement this plan", as secondary detail, not as the primary label.
- After acceptance, render the accepted plan as a collapsed plan card ("计划 · 已接受") with its title, as the reference does with its proposed-plan rows. It should no longer render as a full-width Markdown message with an H1 inside the folded turn.

## Acceptance criteria

- [ ] Unit tests cover the label for each stage kind, the agent option shown as detail, and the accepted plan rendering as a collapsed card.
- [ ] A browser spec shows the Clarify label and the Implement label in en and zh-CN.

## Comments
