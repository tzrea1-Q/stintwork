# 49 — Say what a waiting ticket needs

Status: needs-triage
Blocked by: none

## What to build

Ticket 12 of `parallel-ticket-rounds` was finished except for the maintainer's acceptance. The conversation said only "Ticket 12 is waiting for a reply. The current stint continues after you reply." The developer did not know what to reply or how to go on.

The banner for a ticket waiting inside a sequence shows neither the agent's last message nor a next step. Ticket 44 added the message to the ordinary reply panel, but not to this banner.

This waits for `parallel-ticket-rounds` to be merged, because that work item rewrites the banner.

## Acceptance criteria

- [ ] The banner shows the closing part of the agent's last message and a link to the whole message, as the ordinary reply panel does.
- [ ] It says that the ticket is not resolved yet and that the next step is to reply below.
- [ ] A secondary action, "Accept and resolve ticket 12" / "验收通过，解决工单 12", sends a reply that accepts the result and asks the agent to record the acceptance and resolve the ticket. It is not offered while the agent has an open question or permission request.
- [ ] Only one request shows while the ticket is unresolved.
- [ ] Several waiting tickets in one round each show their own message and action.
- [ ] Unit tests and a browser spec in both languages at 1440 and 390 px.
