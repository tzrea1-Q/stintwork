# 08 — Give a conflicted ticket merge one automatic resolution attempt

Status: ready-for-agent
Blocked by: 07

## What to build

Let an agent try to resolve the paused merge once. The developer can answer its questions and see when explicit intervention is needed.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [ ] Record the attempt against this conflicted merge. Wait for a free place within the same five and start a separate Implement stint in the work item worktree with the current work item model and permission level. Limit its brief to this merge.
- [ ] Identify the resolving stint and ticket on its requests. Keep peers’ requests intact. Its checkpoint completes the merge with both original parents. Apply the same verification as manual recovery before resuming queued merges and authorized starts.
- [ ] Exercise success, failure, abandonment and unverifiable results with real merges and a controllable ACP agent. Verify a full work item waits, no sixth stint starts and a successful attempt resumes automatically. On failure preserve the work, show the reason and wait for explicit retry or manual resolution without another automatic attempt.
