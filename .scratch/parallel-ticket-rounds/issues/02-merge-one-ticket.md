# 02 — Take one local ticket from its own worktree to a verified merge

Status: ready-for-agent
Blocked by: none

## What to build

Follow a single eligible ticket through Implement. The developer can trace the agent’s work from its brief to the commits on the work item branch.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Create a ticket branch and separate worktree from the current work item branch tip at actual start. Record the base commit. Name the ticket, branch and working directory in the brief, use the Tickets handoff for an initial ticket and flag missing evidence. Run the agent and its checks there.
- [ ] Finish unattended only after a normal turn with no queued reply, question, plan or permission outstanding and the ticket resolved in its own worktree. Otherwise keep the stint open for a reply. Collect one handoff and checkpoint once on the ticket branch, preserving agent commits.
- [ ] Show the finished stint awaiting merge. Have the server merge into the work item branch, then prove the recorded ticket tip is in its history and reread the resolved ticket there. Withhold credit and further dependent starts on missing proof. Preserve both sides and report any conflict.
- [ ] Use a controllable fake ACP agent and real Git worktrees. Hold the merge and show that neither a status edit nor a checkpoint suffices. Verify ancestry, the unchanged main checkout and no extra start under single-ticket authorization. Leave safe removal of verified ticket resources to ticket 10.
