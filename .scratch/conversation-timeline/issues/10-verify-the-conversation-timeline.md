# 10 — Verify the nine-stint conversation and maintainer walkthrough

Status: ready-for-agent
Blocked by: 03, 08, 09

## What to build

Make the [exit walkthrough](../spec.md#exit-walkthrough) repeatable on one integrated revision. Use the same long readingtime-shaped Feature for both languages. Record the revision, actual results, screenshot locations, both measurements and the separate maintainer verdict in this ticket's Comments. [Decision 0037](../../../docs/adr/0037-the-work-item-conversation-is-a-timeline-of-stages.md)

## Acceptance criteria

- [ ] Exercise all nine inspectable stints with substantial briefs, exchanges, work steps, handoffs, system events, repeated finding references, raw reports and failed check output. Clarify, Spec and Tickets each have one stint; Implement has two and shows 2/2 tickets resolved. These four passed stages each occupy one row by default.
- [ ] Review opens expanded with four stints on two cards: initial review, automatic fix, checks and failed re-review on the first; independent review on the second. Check that a finding can be traced without repeating it or borrowing later check evidence.
- [ ] At 1440 CSS px viewport width, wait for fonts and conversation layout to settle with default folds untouched. Subtract the conversation content's start from the top edge of the first Review stage heading in the same scroll coordinates, excluding app chrome. Confirm the distance is unchanged by scrolling. Record `en` and `zh-CN` separately; **each must be ≤ 2,500 CSS px**.
- [ ] Run the Playwright conversation and Review round suites in both languages at 1440, 1024, 768 and 390 CSS px, with both colour schemes at 1440 and 390. Retain screenshots. Verify one-line events down to 360 px, visible warnings, reachable details and composer, keyboard navigation and no horizontal page overflow.
- [ ] Switch language with live and old events present. Check all Stintwork text across the conversation, Needs you, Review, checks, recovery and Ship, including dialogs, errors, tooltips, accessible names and announcements. Verify unknown events disclose originals and that messages, project content, instructions, commands and external output are unchanged, with no history writes or instruction resends.
- [ ] The maintainer expands a passed stage, traces a finding to its fix, distinguishes the failed re-review from the independent review, inspects a failed check and identifies outstanding decisions above the composer. Record acceptance or specific failures separately. Neither screenshots nor passing measurements substitute for explicit maintainer acceptance; exit requires both distances to pass and the maintainer to accept.
