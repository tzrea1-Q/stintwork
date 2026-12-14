# 17 — Ask for focused checks in briefs

Status: resolved
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), most of the seven hours went to the agent running the project's full test suite (26–47 minutes each run, four runs) and repeated packaging smoke runs, and then to Stintwork's own checks running the full suite again. The brief tells every stint to "Keep the project checks green" (`packages/core/src/brief.ts`), which agents read as running every check themselves.

## Acceptance criteria

- [x] Implement, fix and Review briefs ask the agent to run the checks that cover its change (the tests for changed modules, typecheck and lint where fast) and to record what it ran. They say that Stintwork runs the configured checks before the re-review and at the Review gate, so the agent should not run the full suite unless the ticket asks for it.
- [x] Brief tests in en and zh-CN cover the new wording for local Markdown and GitHub tickets; other stages' briefs are unchanged.

## Comments

2026-12-14 — Claude: Implemented by Codex (`b91319a`) and verified.
- Implement, fix and Review briefs say: run the checks that cover your change (tests for changed modules, plus typecheck and lint when fast) and record them; Stintwork runs the configured checks before re-review and at the Review gate, so do not run the full suite unless the ticket asks for it. Other stages keep "Keep the project checks green."
- Checks: brief, brief-language, stage-stints and workflows tests (82) in en and zh-CN for local Markdown and GitHub tickets.
