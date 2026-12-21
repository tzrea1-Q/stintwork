# 44 — One request when the agent waits

Status: done
Blocked by: none

## What to build

When the Tickets stint of `parallel-ticket-rounds` finished writing its 12 tickets (2026-12-21), the dock said "Codex is waiting for your reply, request 2 of 2" with **More** beside it, and the approval was the other request. Nothing needed a reply. There was one decision: approve and go to Implement, or ask for changes.

An open stint that waits gives the developer one request, chosen by whether the stage can be approved:

- **It can.** Show only the gate card. The composer stays open for changes; sending a message there is how a developer asks for them.
- **It cannot**, because a condition other than undecided memory proposals is unmet. Show only the reply request, which already says what is missing. The approval would be refused, so it is not offered.

Undecided memory proposals do not count as unmet here, because the gate card decides them. At an evidence gate the present behaviour stays: approving there also ends the stint and collects its findings.

## Acceptance criteria

- [x] `developerRequests` in `packages/web/src/work-item/requests/queue.ts` returns one of the two, by the rule above, in Clarify, Spec, Tickets and Implement, and in custom workflows. Needs you, the top bar count and the board card follow, since they use the same function.
- [x] With one request there is no "Request 1 of 1". The pager appears from two requests on, on every docked card.
- [x] The gate card of a waiting stint shows the end of the agent's last message, as the reply request does, with **View full message**. If the agent did ask something in text, the developer sees it where they decide.
- [x] The reply request has no **More** menu unless an approval is really available from it.
- [x] Replying from the composer while the gate card is shown works as today: the card steps back while the agent works and returns when it waits again.
- [x] A ticket sequence that waits for an unresolved ticket still shows its reply request and its banner.
- [x] Unit tests for each rule, and the browser specs of the dock updated where they asserted two requests.

## Comments

2026-12-21 Claude: The full browser suite found one rule missing: a ticket sequence waiting for its agent showed "Implement is done". It now asks for a reply, with a unit test. All dock specs pass.
