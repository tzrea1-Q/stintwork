<!-- SPDX-License-Identifier: Apache-2.0 -->
# Run independent tickets in parallel during Implement

In [conversation-timeline](../../.scratch/conversation-timeline/issues/), five tickets can start together. Ticket 09 depends only on 07. Once 07 merges, waiting for the other four would delay 09 without giving its agent any work it needs.

## What the developer authorizes

For local Markdown work items, Implement runs up to five unfinished stints per work item. A stint waiting for a reply or permission still counts. GitHub Issues keeps sequential execution because an agent can close a remote ticket before its changes reach the work item branch.

With approval for all tickets, fill free places as soon as tickets become eligible, taking ready tickets in ticket number order. Approval for one [ticket round](../../GLOSSARY.md) freezes the eligible set at the start, even if it contains more than five tickets. Fill places from that set only. Approval for one ticket covers just that ticket. Keep the same scope across restarts.

## Which work counts as resolved

Each ticket gets its own stint, worktree and branch based on the work item branch at the time the ticket starts. The stint checkpoints on the ticket branch. Its brief names that worktree and branch and points to the handoffs and checkpoints of its merged direct blockers. Initial tickets use the Tickets handoff. A retry gives priority to the same ticket's previous progress.

The server merges completed tickets into the work item branch one at a time, preserving their commits, in completion order with ties broken by ticket number. A ticket marked resolved in its own worktree can finish its stint. Dependants can start only once the changes have merged and the ticket is resolved in the [work item worktree](0009-work-item-files-come-from-its-worktree.md). The Implement gate still requires all tickets to be resolved there.

After verifying the merge, remove only ticket worktrees and branches Stintwork created that have no remaining files to preserve or unmerged commits. Keep them and explain why if ownership or safety is uncertain.

## Working with several stints

Keep one work item [conversation](0038-the-work-item-conversation-is-a-timeline-of-stages.md) with an overview of ticket progress and the selected ticket's messages. Identify the source of each request. Replies and interruptions target the selected stint. A settings change applies to that stint at the usual time and to future starts. Other open stints keep their settings and pending requests.

An interruption, failure or unresolved ending pauses only that ticket. Independent tickets can still start and merge. Preserve the affected ticket's work for a reply or explicit retry. On [restart](0012-resume-unfinished-stints-after-server-restart.md), reconcile each stint and its merge with Git before resuming so no ticket starts or merges twice.

## When a ticket merge conflicts

Pause new ticket starts and further merges for the work item. Show the ticket, branches, conflicting paths and recovery options. Stints already running can finish and checkpoint on their own branches.

Automatically attempt resolution once per conflicted merge. Start a separate Implement stint in the work item worktree using the work item's [model](0036-the-developer-chooses-a-model-and-the-model-decides-the-agent.md) and permissions. It counts towards the five and waits for a free place if necessary. It handles only this merge and can ask the developer questions. Its checkpoint completes the merge.

Resume the authorized work automatically once Git confirms both original commits are merged, the worktree is clean and the ticket is resolved. If the attempt fails, is abandoned or cannot be verified, preserve the work and explain what stopped. Wait for explicit retry or manual resolution. Apply the same checks before resuming after manual resolution.

## Decision boundaries and walkthrough

For local Implement tickets only, this supersedes the single-stint rules in [ADR 0025](0025-the-work-item-conversation-is-the-primary-surface.md) and [ADR 0033](0033-advance-the-workflow-between-developer-gates.md), and the checkpoint destination in [ADR 0004](0004-checkpoint-commit-when-a-stint-ends.md). This is the exception to the parallel work deferral in the [brief](../brief.md) and [plan](../plan.md). Developer gates, Review and [Ship conflict resolution](0040-the-agent-resolves-merge-conflicts-in-review.md) stay unchanged.

Reproduce the ten-ticket graph in a temporary project with a controllable fake ACP agent and real Git worktrees and merges. Start 01, 02, 03, 04 and 07 together. Merge 07 first and show 09 starting while the other four run under all-ticket approval. Show clean completion, automatic conflict recovery and a clear stop when recovery fails. Use six independent tickets to prove the sixth waits. Cover limited approvals, a single ticket failure and restart recovery. The maintainer must accept the walkthrough.
