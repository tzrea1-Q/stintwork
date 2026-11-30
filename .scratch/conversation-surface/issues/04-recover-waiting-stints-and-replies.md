# 04 — Rejoin an unfinished stint after a restart

Status: ready-for-agent
Blocked by: 03

## What to build

When the project server restarts, restore the developer’s place in a supported stint and show what happened to each reply. Use the existing recovery and checkpoint paths. [Spec, story 8](../spec.md#implementation-decisions) · [ADR 0012](../../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

## Acceptance criteria

- [ ] Restart the project server while the agent is waiting for a reply. For a supported agent, resume the recorded ACP session, worktree, brief and permission level. The same stint is still waiting. It receives the next developer reply without rerunning the brief, collecting a handoff or creating a checkpoint at restart.
- [ ] Restart with replies known to be queued and with a reply whose delivery was in flight. Preserve submission order and recorded outcomes. Resume delivery where it is known to be safe. Show the uncertain reply and let the developer decide whether to send it again. Reopening the conversation alone never resends it.
- [ ] Exercise the existing interrupted/checkpoint fallback for failed or unsupported recovery. Show the stint outcome, checkpoint evidence and any undelivered or uncertain replies. Preserve the existing safeguards when ownership of the previous process cannot be verified.
- [ ] Test both restart points with a fixture worktree and fake ACP session, inspecting received prompts, JSONL and Git before and after restart. Verify waiting, uncertain and interrupted states are readable at 1440, 1024, 768 and 390 px in English and Simplified Chinese.
