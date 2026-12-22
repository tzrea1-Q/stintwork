# 02 — Take one local ticket from its own worktree to a verified merge

Status: resolved
Blocked by: none

## What to build

Follow a single eligible ticket through Implement. The developer can trace the agent’s work from its brief to the commits on the work item branch.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Create a ticket branch and separate worktree from the current work item branch tip at actual start. Record the base commit. Name the ticket, branch and working directory in the brief, use the Tickets handoff for an initial ticket and flag missing evidence. Run the agent and its checks there.
- [x] Finish unattended only after a normal turn with no queued reply, question, plan or permission outstanding and the ticket resolved in its own worktree. Otherwise keep the stint open for a reply. Collect one handoff and checkpoint once on the ticket branch, preserving agent commits.
- [x] Show the finished stint awaiting merge. Have the server merge into the work item branch, then prove the recorded ticket tip is in its history and reread the resolved ticket there. Withhold credit and further dependent starts on missing proof. Preserve both sides and report any conflict.
- [x] Use a controllable fake ACP agent and real Git worktrees. Hold the merge and show that neither a status edit nor a checkpoint suffices. Verify ancestry, the unchanged main checkout and no extra start under single-ticket authorization. Leave safe removal of verified ticket resources to ticket 10.

## Comments

**2026-12-21 · Codex**

Local Implement tickets now start on a separate branch and worktree at the work item tip. The brief identifies the ticket, branch and directory, uses the Tickets handoff for independent tickets and flags missing evidence. The agent and dependency setup use that directory. A normal settled turn checks the ticket there before collecting the handoff and checkpointing.

The finished stint records a pending merge before Git runs. The server checks both parents' ancestry and rereads the ticket in the work item worktree before recording success. A blocked merge shows both branches and any conflicting paths. Ticket worktrees and branches remain available for ticket 10. GitHub Issues still runs sequentially.

- A controllable fake ACP agent and real Git worktrees exercised a held merge, concurrent work item edits, an unfinished plan, a conflict, a reopened ticket and missing ancestry. A status edit and checkpoint could not release the dependant. The clean merge preserved both histories, left main untouched and started only the authorized ticket. Rewriting the merged history to drop its ticket tip prevented a later dependent start.
- Focused Vitest runs passed 433 core, Git and web tests and 416 server tests across 37 files, counting reruns once. The filtered history run excluded 37 process recovery cases. Server tests used process inspection and loopback access outside the sandbox.
- Core and web builds passed. All 25 Playwright cases passed in `approval-scope`, `sequence-pause` and `sequence-start-failed`. Checked English and Simplified Chinese screenshots at 1440 and 390 CSS px. Build output and screenshots under `packages/web/coverage/e2e/test-results/` remain ignored.
- Typecheck, licence headers, Biome formatting, lint and `git diff --check` passed. Lint reported 16 warnings and 7 informational diagnostics. Used the main checkout's matching Biome 2.5.15 because this worktree lacks its native executable.
