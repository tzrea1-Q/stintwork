# 02 — Show each message once and disclose the original stint materials

Status: ready-for-agent
Blocked by: none

## What to build

Let the developer read the exchange without scrolling through copies of the brief, handoff or findings report. Use recorded origin and message identity, never wording, to decide what belongs in the exchange. [Stories 6–7](../spec.md#messages-and-events)

## Acceptance criteria

- [ ] Show each developer and agent message once in recorded order. Streaming fragments, edits and delivery updates change the corresponding message in place. Keep queued, uncertain and failed delivery distinguishable.
- [ ] Keep the original brief, handoff and raw findings report available on demand in their stint, without rendering collection traffic as ordinary replies. Preserve the existing expandable groups of thoughts, commands and edits.
- [ ] Compare live updates, reconnect and reopened history with the fake ACP agent. Include two identical genuine replies, an answer containing a handoff heading and a report delivered in fragments. Keep ambiguous older content readable without rewriting logs.
- [ ] Switch between English and Simplified Chinese. Localize disclosure names, delivery states, errors and announcements, leaving messages, instructions and original materials verbatim. Switching language sends nothing to the agent.
