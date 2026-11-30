# 03 — Deliver queued replies in submission order

Status: ready-for-agent
Blocked by: 02

## What to build

Let the developer write while the agent works. The project server owns each accepted reply until its delivery outcome is known, even if the developer leaves the conversation. [Spec, stories 3, 4 and 8](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Submit two replies while a turn is running. Both appear as queued in submission order. When the current turn ends, deliver one reply per turn in the same session and update each message’s delivery state. No reply interrupts work or answers an outstanding permission request.
- [ ] Keep working, waiting for permission and waiting for a reply distinguishable. Explain why Finish is unavailable while any reply is pending. If Finish and a submission race, either the accepted reply is accounted for before Finish or the submission is refused.
- [ ] Scope submissions and retries to their originating stint. Refresh the page, switch to a second work item, retry a submission and close the window with replies queued. Reopening the first conversation shows the same messages and outcomes from the local JSONL history. Each accepted reply reaches only its intended agent, once.
- [ ] Exercise the queue and duplicate submission through public actions with the fake ACP agent. Inspect the calls in order and stop a stint with a queued reply to verify undelivered text stays visible. Check the queued and delivered states at 1440, 1024, 768 and 390 px in English and Simplified Chinese.
