# 05 — Read the agent’s messages and answer permissions inline

Status: ready-for-agent
Blocked by: 01

## What to build

In each segment, keep the conversation readable while the agent works. Reveal the steps behind a message on demand and answer permission requests where they occur. Reuse the existing event stream, permission details and live answer action. [Spec, stories 5 and 6](../spec.md#user-stories)

## Acceptance criteria

- [ ] Keep developer and agent messages in order and plans visible with their current progress. Consecutive thoughts, commands and reported edits arrive in a collapsed group. A message or permission request ends that group. Later steps form a new group.
- [ ] Expand or collapse a group with keyboard or pointer. Read the supplied thoughts, command status and output, and edit paths or details. Updates to a tool call change the original step in place, including when an update arrives after the next message.
- [ ] Show each permission request outside the steps, with the agent’s choices, supplied details and outcome. Answer through its live binding during work or handoff collection. The agent receives the choice and Needs you reflects the same decision. Historical requests are read-only. After recovery, enable an answer only when the agent renews the binding.
- [ ] In a browser fixture stream a message, consecutive steps, a permission request, more steps and a final message. Answer the request and compare live output with replay after refresh and with an older stint log. At 1440, 1024, 768 and 390 px in English and Simplified Chinese, check keyboard disclosure, visible permission controls and long output scrolling within its group.
