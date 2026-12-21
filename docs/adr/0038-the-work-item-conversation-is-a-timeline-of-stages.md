<!-- SPDX-License-Identifier: Apache-2.0 -->
# The work item conversation is a timeline of stages

In the [readingtime walkthrough](../../.scratch/the-workflow-runs-itself/issues/10-verify-the-m23-exit.md), repeated briefs and handoffs buried the conversation. The same finding appeared up to four times, yet the developer could not tell what was blocking Review.

## Reading the conversation

Keep stages in chronological order. The current stage opens expanded. A stage that passed its gate folds into one row showing its name, concrete outcome and gate result. For Implement, that includes the number of tickets resolved. Expanding the row reveals the stints and decisions. Reopening a stage starts a new section at that point in time. Keep earlier sections in place, mark invalidated approvals as stale and never infer approval from missing history.

Show each developer and agent message once, in order. Keep the brief, handoff and raw reports available on demand. Use their recorded origin to distinguish them from messages, since two genuine messages can have identical text. Give each system event one line, even on narrow screens. Keep the outcome and any warning visible, with full paths, errors and decision reasons available on expansion.

## One card per Review round

Group the initial review, its automatic fix, checks and re-review on one card. Present each finding once. A developer sending findings back starts a new round with the fix. An independent review also starts a new round. In readingtime, the failed re-review belongs to the first card and the subsequent independent review to the second. An unreadable report leaves the result unknown, never zero findings.

Show the latest checks with their names, status, duration, commit and freshness. Include a short excerpt for a failure, with the command and available full output on demand. Each past round shows only evidence that can be traced to it. Reruns can share a name and commit, so copying today's results into older cards would misrepresent them. Keep the failed checks, commits and reason for an override as required by [ADR 0034](0034-approve-review-over-failed-checks-with-a-reason.md).

## Decisions stay within reach

Keep history read-only. Dock everything that needs the developer for this work item above the composer, including questions, permissions, plans, memory proposals, gates, recovery and Ship decisions. Show one request at a time, prioritise blockers, and show the count and a way to switch. Explain blockers there even when the evidence opens separately.

Use the developer's current language for all Stintwork text in the conversation and its related flows, including errors and accessibility text. For older records, describe known events in that language and give unknown ones a localised explanation with the original available. Preserve developer and agent text, agent instructions, commands and external output verbatim.

This partly supersedes [ADR 0025](0025-the-work-item-conversation-is-the-primary-surface.md) on how the conversation presents stints and gate decisions. It leaves [stage closing](0029-stop-interrupts-the-turn-approving-closes-the-stint.md) and [workflow advancement](0033-advance-the-workflow-between-developer-gates.md) unchanged. The timeline uses existing records without a new history store or per-run check archive.

## Walkthrough

Use a long nine-stint conversation shaped like readingtime, with one stint each for Clarify, Spec and Tickets, two for Implement and four in Review. At a viewport width of 1,440 CSS pixels, measure from the start of the conversation content to the top of the first Review stage heading with the default folds, independent of scroll position. The distance must be at most 2,500 CSS pixels in both English and Simplified Chinese. The maintainer must also accept the walkthrough.
