# 45 — The gate shows what you approve

Status: done
Blocked by: 44

## What to build

The Tickets stint stopped twice. First it wrote "12 tickets drafted … waiting for your confirmation" without listing them, because the `to-tickets` skill asks for approval in conversation before writing files. The developer could only answer "confirm" to something they had not seen. Then the finished stage asked for approval and showed no tickets either.

The stage gate is where the developer approves. So the agent writes its output to the work item's worktree without asking first, nothing is committed or started before the gate, and the gate card shows that output.

## Acceptance criteria

- [x] The brief of a stage with a `spec` or `tickets` gate, for a local tracker, says: this stage's approval gate replaces any confirmation step in the skill; write the output straight away; the developer reads it at the gate and replies with changes. For GitHub Issues, creating issues is visible to others, so the agent still asks first.
- [x] Every brief says: when you do wait for the developer, the message itself must hold what they need to decide, such as the full proposed list, not a count or a summary of it.
- [x] At the Tickets gate the card lists every ticket without opening anything: number, title, what it is blocked by or that it can start now, and one line on what it delivers. Opening a row shows the ticket's full text.
- [x] At the Spec gate the card shows the spec's title and the opening of its Solution section, and opens the full spec.
- [x] Twelve tickets fit: the list scrolls inside the card, and the approve button, the scope choice and the composer stay visible at 1440, 768 and 390 px, in both languages and themes.
- [x] The list follows the files while the agent changes them after a reply.
- [x] Large or unusual tickets do not break it: no "What to build" section, no blockers, missing blockers, a long title, a cancelled ticket.
- [x] An ADR records that the gate replaces the skill's confirmation and that the card shows the output. `docs/getting-started.md` matches.
- [x] Unit tests, and a browser spec with twelve tickets including keyboard use of the rows.

## Comments

2026-12-21 Claude: Rendered the gate with the twelve real tickets of `parallel-ticket-rounds`, read-only. The list scrolls with the dock while the card's title, last message and approve button stay pinned, so there is one scroll area. Rows of tickets that cannot start show their blockers or status. The one-line summary also reads the `**What to build:**` form of the to-tickets template. A missing blocker blocks the gate, so that case shows the reply request and is covered by unit tests.
