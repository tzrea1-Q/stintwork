# 11 — Bring every ticket stint to one Implement gate

Status: resolved
Blocked by: 06, 08

## What to build

Give the developer one decision on the combined work item result, with the outstanding decisions from every relevant stint visible together.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Require every ticket resolved in the work item worktree, every ticket merge verified and no outstanding stint or merge. Enforce this on the server and explain blockers in the conversation. Preserve existing checks and developer approval.
- [x] Gather all undecided memory proposals and unconfirmed Unresolved items since the previous gate, including earlier attempts and conflict resolution. Attribute them to their stints. Unattended finishing cannot decide them.
- [x] Exercise a limited scope with outstanding tickets, an interrupted peer, an unmerged checkpoint, a conflict and a retry. Verify none can bypass requirements. After the final verified result, expose one unapproved Implement gate with all pending decisions and no automatic Review start. Check the other stage gates remain unchanged.

## Comments

### 2026-12-21 · Implementation and verification

The local Implement gate checks the work item worktree and verifies that each merged result and checkpoint is still in the work item branch history. Tickets already resolved at the first isolated stint’s base can carry forward. Changing an outstanding ticket’s status alone cannot supply a missing merge. The conversation explains what is outstanding, and the server checks the evidence again at approval.

The latest attempt supplies each ticket result. Earlier attempts and conflict resolution stints still contribute their pending memory proposals and Unresolved items, identified by stint. Finishing a limited scope leaves the remaining tickets outstanding. Finishing all ten tickets leaves one unapproved Implement gate without starting Review.

- Server tests passed across eight files. The Review, GitHub and gate output suites passed 151 tests. After correcting the retry fixture to commit the reopened ticket before branching, all 66 tests in the five stage closure, gate, merge and ticket round files passed on rerun. Real Git with fake agents covered interrupted peers, a held checkpoint, conflict recovery, incomplete confirmations, rewritten history and the ten-ticket graph with five concurrent stints.
- All 320 focused core and web tests passed across ten files. Core and web builds passed with a Vite chunk size warning.
- All 40 Playwright cases passed for the combined gate, ticket selection and conflict recovery in English and Simplified Chinese. Checked keyboard navigation and reviewed screenshots at 1440 and 390 CSS px in both languages. Build output and screenshots under `packages/web/coverage/ticket-11-final/` remain ignored.
- Typecheck, formatting and lint passed with 16 lint warnings and 7 infos. The full suite was not run.
- After marking ticket 11 resolved, all 263 tests across the project, work item, ticket parsing and core text files passed, including the checks against this repository’s tracker. Git diff checks passed.
