# 01 — Fold each passed stage visit into one outcome row

Status: resolved
Blocked by: none

## What to build

Open the conversation at the current stage and let the developer expand earlier outcomes without losing the order of the work. Derive visits from the configured workflow, gate and merge records and available stints, not a new history store. [Stories 1–5](../spec.md#stages-and-stints)

## Acceptance criteria

- [x] Show the current stage expanded even before its first stint, at a gate with no open stint and in a workflow without tickets. Show a live stint and its recorded copy in one place.
- [x] Passing a gate folds that visit into one row with the stage, concrete outcome and gate result. Show the spec produced, tickets created or distinct tickets resolved (e.g. Implement · 2/2 tickets resolved · Passed). Several stints on a ticket count once. Only a recorded merge establishes Shipped.
- [x] Expanding reveals the ordered stints, agents, optional tickets, decisions and available gate details (who, when, commit). Mark gaps explicitly. A checkpoint, finished stint or later stage is not proof of approval; never backfill an earlier visit with today's counts or approval.
- [x] Exercise Implement → Review → Implement through project snapshots, live updates and replay. Keep both earlier sections in place and invalidated approvals visibly stale even when folded. Approving the new visit does not change old outcomes.
- [x] Verify keyboard expansion and accessible labels in English and Simplified Chinese. Opening, folding and replaying history never start work or change a gate.

## Comments

**2026-12-17 · Implement.** The conversation groups stints by dated visits. Local and GitHub approvals capture distinct ticket counts in the workflow. Replacing an approval or reopen retains the prior decision under that stage’s `superseded` field. Existing records without counts show a gap; no old logs were rewritten.

- Vitest (`--maxWorkers=2`): 305 passed across core gates/workflows, server gates/GitHub gates/workflow writes, web Conversation/timeline rows/catalog. The local project server returned both counts after reapproval.
- Core and web builds passed. Chrome Playwright (`conversation-gate.spec.ts`, `conversation.spec.ts`, `ship-from-conversation.spec.ts`): 82 passed at 1440, 1024, 768 and 390px in `en` and `zh-CN`, including light and dark at 1440 and 390px. The live/reload fixture used indexed workflow records and intercepted snapshot, socket and replay routes. It verified 2/2 stayed stale beside the new 3/3 approval, keyboard focus and no workflow writes.
- Reviewed stage-divider screenshots in both languages at 1440 and 390px: folded outcome and current heading were legible without clipping. Screenshots remain under `packages/web/coverage/e2e/test-results/` (not committed). Coordinator review and the maintainer walkthrough are separate.
- `pnpm typecheck`, `pnpm lint` (14 warnings, 9 infos, no errors), Biome format check on changed source files and `git diff --check` passed. No full suite or ticket 10 exit measurement.
