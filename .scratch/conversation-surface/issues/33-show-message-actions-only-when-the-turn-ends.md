# 33 — Show message actions only when the turn ends

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03: in the middle of a turn, an intermediate agent message ("我会先用 grilling 和 domain-modeling 技能核对……") shows a copy button and a time (22:49), followed by more work. The developer expects these only at the end.

The reference (`apps/web/src/components/chat/MessagesTimeline.logic.ts`, `showAssistantMeta`) shows the copy button and time on the turn's terminal agent message only, and only once that response is no longer in progress. Intermediate messages carry no footer, whether they sit inside the fold or are live.

Apply the same rule in the live turn and in folded turns. Hover-revealed copy on intermediate messages is not required.

## Acceptance criteria

- [ ] Unit tests cover: no footer on intermediate messages; no footer while the turn is running; a footer on the final message after the turn ends; and a footer on an interrupted turn's last message, as the reference does.
- [ ] A browser spec checks a live turn with two agent messages: neither shows the footer while the turn runs, and only the last does after it ends.

## Comments
