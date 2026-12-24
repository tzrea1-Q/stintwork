# 06 — Retry a failed ticket without stopping independent work

Status: resolved
Blocked by: 04

## What to build

Keep the failed ticket’s edits and prior attempts available. Explain why it stopped and let the developer retry that ticket while independent work continues.

[Spec](../spec.md#one-conversation-several-stints) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Pause only the affected ticket on a failed start, failed stint or unresolved ending. Preserve its work and checkpoint when safe. Keep dependants blocked and allow independent tickets to start, finish and merge. Never automatically retry a failure.
- [x] Distinguish an interruption from an ending. A reply continues the same interrupted stint, which still occupies a place. An explicit retry checks eligibility, capacity and ownership, protects prior edits and leads the brief with this ticket’s progress.
- [x] Fail 01 after an edit using a controllable agent and real Git. Verify 05 waits while 07 merges, then retry 01 and check the preserved edit, brief, earlier attempt and final ancestry. Race retries at capacity and verify no duplicate writer. Cover failure before launch and an unresolved ending.

## Comments

### 2026-12-21 · Implementation and verification

Local Implement keeps a pause for each failed launch, failed stint or ending without a verified result. The conversation shows the reason and lets the developer retry a specific attempt while peers run. A fresh all-ticket or round authorization skips paused tickets. Interrupting a turn keeps its place and its Stint identity.

A retry checks the latest attempt, eligibility, ownership and capacity. It forks from the current work item tip and merges the previous checkpoint into the new ticket branch before dependency setup. The old worktree and log remain available. A missing checkpoint, a moved branch or uncommitted changes in a previous work stint stop the retry for inspection. The brief leads with the ticket’s previous progress and checkpoint, followed by direct blocker evidence.

- With real Git and controlled fake ACP agents, 01 committed one change, made another edit and failed. Ticket 07 merged and 09 started. Three concurrent retries of 01 produced one new writer in the fifth place. The retry read both changes and 07’s result. Ticket 05 waited through the verified merge of 02, then received both blocker handoffs and checkpoints after 01 merged. The original checkpoint reached the work item branch, both attempts remained in history and main stayed unchanged.
- A dependency setup failure left five independent tickets running. Interrupting 03 kept its place, and a reply continued the same stint without a checkpoint. Finishing unresolved 02 freed one place for competing retries. Separate checks rejected stale retries, changed eligibility and dirty prior work. Reopening 01 during handoff kept its checkpoint out of the work item branch until explicit retry, even after a fresh round started 09.
- A focused Vitest run passed 488 tests across 23 files, including GitHub sequencing. After the final changes, 402 tests across 17 core, server and web files passed, along with 44 work item and ticket parsing tests. Counts overlap. The full suite was not run.
- All 26 Playwright ticket sequence and ticket stint cases passed in local Chrome. Checked keyboard access, focus return and layout in English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px, plus 360 for ticket stints. Both colour schemes passed at 1440 and 390. Reviewed progress screenshots at 1440 and 390 in both languages. Screenshots in `packages/web/coverage/ticket-06/` and build output remain ignored.
- Core and web builds, typecheck, lint, Biome formatting on the changed TypeScript files and Git diff checks passed. Lint reported 16 warnings and 7 infos, with none on changed files. Vite warned about chunk size and web tests logged the existing Avatar ref warning.
