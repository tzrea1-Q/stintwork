# 02 — Answer an agent and finish the same stint

Status: ready-for-agent
Blocked by: 01

## What to build

A Clarify question leaves the stint open. The developer answers from the composer and chooses **Finish stint** when the exchange is over. [Spec, stories 3 and 9](../spec.md#user-stories) · [ADR 0028](../../../docs/adr/0028-keep-stints-open-across-replies.md)

## Acceptance criteria

- [ ] After the agent asks a question and ends its turn, show that it is waiting for a reply. Send an answer through the composer and observe the agent use it in the same ACP session, with the original brief and permission level. History shows the developer’s message followed by the agent’s response. The stint ID and branch HEAD stay the same between turns in a fixture where the agent makes no commits.
- [ ] Only the developer can initiate normal completion, including when the agent says it is ready. Allow Finish while waiting for a reply with an empty queue. Explain why Finish is unavailable during work or a pending permission decision. Once finishing starts, close the composer and reject later submissions on the server.
- [ ] Collect the handoff in the same session and checkpoint once. Repeated Finish requests and reconnects return the same outcome. Verify one checkpoint for a changed worktree and the existing HEAD for a clean one. Missing handoff or checkpoint evidence is visible. Stop and agent failure keep their existing end states and checkpoint behavior.
- [ ] Drive start, reply, Finish twice, Stop and failure through the existing public project-server actions with a fake ACP agent and fixture worktree. Inspect prompts, local JSONL history and Git. At 1440, 1024, 768 and 390 px in English and Simplified Chinese, verify the waiting state and the composer and Finish controls are reachable.
