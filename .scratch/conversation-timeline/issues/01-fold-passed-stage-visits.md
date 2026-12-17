# 01 — Fold each passed stage visit into one outcome row

Status: ready-for-agent
Blocked by: none

## What to build

Open the conversation at the current stage and let the developer expand earlier outcomes without losing the order of the work. Derive visits from the configured workflow, gate and merge records and available stints, not a new history store. [Stories 1–5](../spec.md#stages-and-stints)

## Acceptance criteria

- [ ] Show the current stage expanded even before its first stint, at a gate with no open stint and in a workflow without tickets. Show a live stint and its recorded copy in one place.
- [ ] Passing a gate folds that visit into one row with the stage, concrete outcome and gate result. Show the spec produced, tickets created or distinct tickets resolved (e.g. Implement · 2/2 tickets resolved · Passed). Several stints on a ticket count once. Only a recorded merge establishes Shipped.
- [ ] Expanding reveals the ordered stints, agents, optional tickets, decisions and available gate details (who, when, commit). Mark gaps explicitly. A checkpoint, finished stint or later stage is not proof of approval; never backfill an earlier visit with today's counts or approval.
- [ ] Exercise Implement → Review → Implement through project snapshots, live updates and replay. Keep both earlier sections in place and invalidated approvals visibly stale even when folded. Approving the new visit does not change old outcomes.
- [ ] Verify keyboard expansion and accessible labels in English and Simplified Chinese. Opening, folding and replaying history never start work or change a gate.
