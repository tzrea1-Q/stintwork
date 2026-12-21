# 11 — Bring every ticket stint to one Implement gate

Status: ready-for-agent
Blocked by: 06, 08

## What to build

Give the developer one decision on the combined work item result, with the outstanding decisions from every relevant stint visible together.

[Spec](../spec.md#from-brief-to-merge) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Require every ticket resolved in the work item worktree, every ticket merge verified and no outstanding stint or merge. Enforce this on the server and explain blockers in the conversation. Preserve existing checks and developer approval.
- [ ] Gather all undecided memory proposals and unconfirmed Unresolved items since the previous gate, including earlier attempts and conflict resolution. Attribute them to their stints. Unattended finishing cannot decide them.
- [ ] Exercise a limited scope with outstanding tickets, an interrupted peer, an unmerged checkpoint, a conflict and a retry. Verify none can bypass requirements. After the final verified result, expose one unapproved Implement gate with all pending decisions and no automatic Review start. Check the other stage gates remain unchanged.
