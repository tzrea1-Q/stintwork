<!-- SPDX-License-Identifier: Apache-2.0 -->
# Conversation timeline

Status: ready-for-agent

## Problem Statement

By the time [readingtime reached Review](../the-workflow-runs-itself/issues/10-verify-the-m23-exit.md#comments), the developer had to scroll past repeated briefs, handoffs and raw reports to find what the agents had said. A finding could appear four times. A failed re-review, a later independent review and failed checks left the developer unsure which evidence mattered and what still blocked approval. English system text made the conversation harder to follow in Simplified Chinese.

## Solution

The conversation opens with its current stage expanded and one outcome row for each stage that passed its gate. Expand a row to read the exchanges and decisions in order. Each Review round has one card showing what was found, what happened next and which checks can be traced to it. The developer can read any part of the history while the next request and its blockers stay above the composer. Stintwork describes events in the developer’s current language. [Decision 0038](../../docs/adr/0038-the-work-item-conversation-is-a-timeline-of-stages.md)

## User Stories

1. As a developer returning to a work item, I want the current stage expanded, so I can pick up where work stopped.
2. As a developer scanning earlier stages, I want each outcome and gate result on one row, so I can see what passed and how many tickets were resolved.
3. As a developer checking a decision, I want to expand its stage and see the agent, ticket, exchanges and gate record, so I can trace the decision to the work.
4. As a developer reopening Implement after Review, I want the new work after the earlier Review, so I can see which approvals became stale.
5. As a developer reading incomplete history, I want gaps identified, so I can distinguish missing evidence from a passed gate.
6. As a developer following a live stint, I want each message shown once in order, even across reconnects, so I can follow replies without losing genuine repetitions.
7. As a developer investigating a stint, I want its brief, work, handoff and raw reports available on demand, so I can inspect exactly what the agent received and returned.
8. As a developer using a narrow window, I want to see the event, result and warning together, so I can spot trouble before expanding long details.
9. As a developer following Review, I want a finding and its linked fix, checks and re-review together, so I can tell what happened to it.
10. As a developer requesting another fix or an independent review, I want a separate round, so I can compare its outcome with the previous one.
11. As a developer facing an unreadable report, I want to see that the result is unknown and what to do next, so I cannot mistake it for a clean review.
12. As a developer assessing checks, I want each result’s status, duration, commit and freshness, so I know whether it counts toward the current gate.
13. As a developer diagnosing a failure, I want a short excerpt followed by access to the command and available output, so I can investigate without reading every log.
14. As a developer revisiting an approval after a rerun, I want the original failed checks and approval reason, so I can tell what risk was accepted.
15. As a developer reading earlier messages, I want blocking requests to stay in reach above the composer, so I can respond without finding a particular stint.
16. As a developer with several requests, I want the count and a way to switch between them, so I can address a blocker first and return to the others.
17. As a developer at a gate, I want to see unmet conditions and the available actions before trying to approve, so I can resolve them directly.
18. As a developer recovering work or shipping it, I want the relevant decision in the same place, so I can continue without hunting through history.
19. As a developer switching languages, I want existing events, errors and accessible labels to follow my choice, so I can understand the whole flow while preserving original evidence.

## Implementation Decisions

### Stages and stints

- Derive the timeline from the work item’s workflow, gate and merge records, stint history, live stint and review evidence. Use the configured stages, including workflows without tickets. A live stint and its recorded copy occupy one place. Opening, folding and replaying history have no workflow effects.
- Group stints by each visit to a stage in chronological order. Show the current stage even before its first stint and while waiting at a gate with no open stint. Passing the gate folds that visit into one row with the stage name, concrete outcome and gate result. Examples include the spec produced, tickets created and **Implement · 2/2 tickets resolved · Passed**. Count resolved tickets once even if a ticket took several stints. Use a recorded merge for Shipped.
- Expansion reveals the stints, agent and optional ticket, decisions and available gate details including who, when and which commit. A finished stint, a checkpoint or a later stage alone cannot prove approval. If evidence is missing, show what is known and identify the gap. Never substitute today’s ticket counts or approval for an unverified earlier outcome.
- A reopen starts another section at the time of reopening. For Implement → Review → Implement, retain both earlier sections in place, mark invalidated approvals stale even when folded and open the new Implement section. Approval of the new visit leaves the earlier history intact.

### Messages and events

- Render each developer and agent message once in recorded order. Streaming updates, edits and delivery changes update the corresponding message. Preserve queued, uncertain and failed delivery states. Keep thoughts, commands and edits inspectable in their existing folded groups.
- Use recorded origin and message identity to distinguish conversation from the brief, handoff collection and findings report. Keep these originals behind disclosures in the relevant stint. A repeated sentence or a report heading in a genuine answer is still a message. Preserve ambiguous older content when its origin cannot be established.
- Give each system fact one collapsed line, including starts and their causes, checkpoints, permission and memory decisions, gate outcomes, recovery and merges. Keep the event type, result and any warning visible even at narrow widths. Expand for full paths, errors, failed checks, commits and reasons. Long details may wrap or scroll within their own area.

### Review rounds and checks

| Recorded work | What the developer sees |
|---|---|
| Initial review | One card with the reviewed commit, progress and findings. A valid empty report shows zero findings. |
| Linked automatic fix, checks and re-review | The same card follows the fix through its checkpoint and re-review. An unresolved fix or failed re-review stays on that card with its reason. |
| Developer sends findings back | A new card starts with the requested fix and includes its linked checks and re-review. Refer back to the original findings without copying them. |
| Independent review | A new card starts with that review, even on the same commit. |
| Missing or unreadable report | Show an unknown result, the failure and available original. Explain the blocker and recovery action above the composer. |

Use recorded links between stints to group the work. When older records lack those links, keep the stints readable without guessing a connection from their order. Keep each stint’s exchanges accessible within its round. Show each finding once with its severity, location, explanation and decision where recorded. Use references or counts elsewhere. Preserve distinct findings with identical wording. Only the applicable latest review supplies current findings. A fix supplies no review verdict.

Show the latest checks for the work item with name, status, duration, commit and freshness under the existing evidence rules. Distinguish checks that are unconfigured, have yet to run, are pending, running, cancelled, passed or failed. A failure shows a bounded, readable excerpt when available. Reveal the command and available full output on demand. Identify unavailable or partial output accurately.

Attribute historical results and output only to a verifiable execution in that round. A matching name and commit cannot distinguish reruns. If only the latest execution remains, keep it identifiable as latest and leave unverified historical details unavailable. A later pass cannot erase an earlier override. Under [decision 0034](../../docs/adr/0034-approve-review-over-failed-checks-with-a-reason.md), only failed checks as the sole unmet condition allow approval with a nonblank reason. Keep the warning visible and preserve the failed names, their commits and reason in the conversation and approval commit.

### Requests above the composer

- Keep history read-only. Dock the current work item’s requests above the composer independently of timeline scroll and folds. Include questions and replies, permissions, plan decisions, memory proposals, unresolved handoff items, gates, finding and check decisions, paused starts, sign-in, recovery and Ship. Keep project warnings and other work items out of the count.
- Show one request at a time, defaulting to a blocker. Show the total and allow switching when several are pending. Count a decision handled inside a gate card only once. Switching requests leaves them pending. Resolution updates the count and exposes the next request. Clear the area when none remain. Historical or expired requests cannot be answered.
- State what blocks progress and how to proceed in the dock, including undecided findings and missing, failed or stale checks. Detailed evidence and confirmations may open separately. Preserve keyboard access, focus return and access to the composer. Keep existing safeguards for approvals, retries, memory restores, publishing and merging. Record outcomes in history.

### Language

Use the current English or Simplified Chinese catalog and glossary throughout the conversation, Needs you, Review, checks, recovery and Ship flows, including status text, dialogs, errors, tooltips, accessible names and announcements. Re-render known historical events in the selected language. For an unknown legacy event, give a localized explanation and disclose the original. Preserve developer and agent text, project names and content, agent instructions, commands and external output verbatim. Changing language never rewrites history or resends instructions.

## Testing Decisions

Test what the developer can read and do through the existing conversation, request and Review flows. Use the project server’s snapshot, live updates and stint replay with fixture work items. Use the existing fake ACP agent where recording and replay must agree. Assert observable outcomes and recorded decisions, independent of component structure.

- Compare live, reconnected and reopened conversations. Include two identical genuine replies, a message resembling a handoff, streamed report fragments, stale approvals, missing history and a gate without an active stint.
- Exercise an empty report, an unreadable re-review, a developer-requested fix and an independent review. Rerun the same check on the same commit with a different result and output. Verify the older card cannot inherit either and a recorded override survives. Verify stale evidence and undecided findings still block approval.
- With multiple requests and another work item, scroll into history, switch requests, inspect evidence, resolve a blocker and refresh. Check the count, keyboard focus, remaining actions and read-only outcomes. Switch language with old and live events present and compare original content.
- Follow the existing Playwright conversation and Review round suites at 1440, 1024, 768 and 390 CSS px in `en` and `zh-CN`, with both colour schemes at 1440 and 390. Check one-line events down to 360 px, unclipped warnings, reachable details and composer, and no horizontal page overflow. Retain screenshots for review.

### Exit walkthrough

Use the same long readingtime-shaped Feature in both languages. Include substantial briefs, exchanges, work steps, handoffs, system events, repeated finding references, raw reports and failed check output. Keep all nine stints available to inspect.

| Stage | Stints | Default presentation |
|---|---:|---|
| Clarify, Spec, Tickets | 1 each | Three passed stages, one outcome row each |
| Implement | 2 | One passed stage with two resolved tickets |
| Review | 4 | Expanded with two cards. The first contains the initial review, automatic fix, checks and failed re-review. The second contains the independent review. |

At a viewport width of **1,440 CSS px**, wait for the conversation and fonts to settle with the default folds untouched. Measure the top edge of the first Review stage heading minus the start of the conversation content in the same scroll coordinate system. Exclude application chrome. Verify the distance is unchanged by scrolling. Record both distances. **Each must be at most 2,500 CSS px.**

The maintainer also walks the conversation, expands a passed stage, traces a finding to its fix, distinguishes the failed re-review from the independent review, inspects a failed check and identifies the outstanding decisions from above the composer. Record the maintainer’s verdict separately. Exit requires both measurements to pass and the maintainer to accept the walkthrough.

## Out of Scope

No new history store, per-run check archive, rewrite of old logs or reconstruction of missing evidence. No change to [stage closing](../../docs/adr/0029-stop-interrupts-the-turn-approving-closes-the-stint.md), [workflow advancement](../../docs/adr/0033-advance-the-workflow-between-developer-gates.md), agent selection, approval authority or Ship authorization. Sidebar and Pipeline redesign and translation of unrelated surfaces are separate work.
