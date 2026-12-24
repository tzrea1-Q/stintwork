<!-- SPDX-License-Identifier: Apache-2.0 -->
# Parallel ticket rounds

Status: ready-for-agent

## Problem Statement

Five tickets in [Conversation timeline](../conversation-timeline/issues/) could start together. Running them one at a time makes the developer wait for unrelated work. Waiting for all five to finish would still delay ticket 09, which depends only on 07. The developer needs 09 to start as soon as its branch can include 07’s changes.

## Solution

During Implement, Stintwork runs up to five independent ticket stints per local Markdown work item. Each works on its own branch in its own worktree. Stintwork merges finished tickets back into the work item branch one at a time. With all tickets authorized, 09 starts as soon as 07 has merged and a place is free, even while the other four stints are running.

The developer can limit work to one ticket round or one ticket, follow progress in one conversation and answer each agent separately. If a merge conflicts, Stintwork tries to resolve it once and shows what needs attention if it cannot continue safely. [Decision 0041](../../docs/adr/0041-parallel-ticket-rounds.md)

## User Stories

1. As a developer, I want to authorize all tickets once, so that eligible work continues while I am away.
2. As a developer, I want to see which tickets belong to a round before authorizing it, so that I know where work will stop.
3. As a developer, I want to authorize just one eligible ticket, so that I can inspect its result before committing to more work.
4. As a developer, I want waiting agents counted towards the limit, so that I can bound the number of open stints.
5. As a developer, I want each ticket to start from the current work item branch, so that its agent has its blockers’ changes and a separate place to edit and test.
6. As a developer, I want each agent to receive the handoffs of its direct blockers, so that I do not have to explain their decisions again.
7. As a developer, I want each ticket’s commits preserved, so that I can trace a change back to its stint.
8. As a developer, I want to distinguish a finished stint from a merged ticket, so that I can see why a dependant is waiting.
9. As a developer, I want to read one ticket’s exchanges while following the others’ progress, so that simultaneous messages are easy to follow.
10. As a developer, I want questions, plans and permission requests identified by ticket, so that each answer reaches the right agent.
11. As a developer, I want to interrupt one agent and reply later, so that independent work can continue.
12. As a developer, I want to change settings for my selected stint and future starts, so that other open stints keep their agreed permissions.
13. As a developer, I want to retry a failed ticket with its work intact, so that I can build on the progress it made.
14. As a developer, I want to see which merge conflicted and what the agent is doing about it, so that I can help or resolve it myself.
15. As a developer, I want a restart to preserve my authorization and recognize completed merges, so that work is neither repeated nor silently expanded.
16. As a developer, I want Stintwork to explain any ticket worktree or branch it keeps, so that I can recover outstanding work.
17. As a developer, I want one Implement gate covering every stint, so that I can decide on the combined result before Review.
18. As a maintainer, I want a repeatable walkthrough with controlled completion order, so that I can verify concurrency, dependency order and recovery.

## Implementation Decisions

### What can start

Keep the existing scope choices when approving Tickets or continuing Implement. Core determines eligibility from the [work item worktree](../../docs/adr/0009-work-item-files-come-from-its-worktree.md). A ticket must be `ready-for-agent`, unresolved and have every blocker resolved there. A blocker being implemented must also have its merge verified. Recheck eligibility at each start.

| Authorization | Which tickets can start | When to stop |
|---|---|---|
| All tickets | Fill free places in ascending ticket number order. Reconsider newly eligible tickets after each verified merge without waiting for peers. | All resolved, or no further work can proceed. |
| One ticket round | Record **all** eligible ticket numbers at the start, including those beyond the first five. Fill places only from that set, in number order. | The set is exhausted or cannot progress. Newly eligible tickets need fresh authorization. |
| One ticket | Only the named eligible ticket. | Its merge unlocks no further starts under this authorization. |

The project server enforces **at most five unfinished stints per work item** across automatic starts, manual starts, retries and recovery. Reserve capacity before launching. A stint waiting for a reply, plan decision or permission, or left open after an interruption, still counts. A finished stint awaiting merge frees its place, but its ticket cannot start again. Concurrent requests cannot claim the same ticket or place twice.

Show the scope, outstanding work and reason for any pause. Skip deferred tickets while independent work is eligible. Identify missing blockers, cycles and unreadable tracker data. When no authorized work can progress, explain what the developer can retry or authorize next. Never infer permission to widen a scope, restart a failed ticket or continue an exhausted round.

### From brief to merge

1. Create a separate ticket branch and worktree from the work item branch tip at **start time**. Record the base commit and identify the ticket, branch and working directory in the brief. Run the agent and its checks there. Initial tickets use the Tickets handoff. Include each merged direct blocker’s handoff and checkpoint reference. On retry, lead with that ticket’s own previous progress. Flag missing evidence instead of substituting the last unrelated stint.
2. Follow the [unattended finishing rules](../../docs/adr/0033-advance-the-workflow-between-developer-gates.md). After a normal turn, require no queued reply, question, plan or permission outstanding and a resolved ticket in **its own worktree**. Otherwise leave the stint open for a reply. Collect the handoff and checkpoint once on the ticket branch. Preserve agent commits.
3. The server merges successful ticket results into the work item branch one at a time in recorded completion order, breaking ties by ticket number. Preserve commit ancestry. Verify the intended ticket tip is included and reread the ticket as resolved in the work item worktree before crediting progress or releasing dependants. A status edit, handoff or checkpoint alone cannot release them.
4. After verification, remove only Stintwork-created ticket worktrees and branches with proven ownership, no files left to preserve and no unmerged commits. Keep and identify anything uncertain, dirty or ahead, with the reason. Retain stint history and checkpoint references.

The Implement gate requires every ticket resolved in the work item worktree, all ticket merges verified and no outstanding stint or merge. Gather undecided memory proposals and unconfirmed Unresolved items from all relevant stints. Keep the existing developer gate and checks. Completing a limited scope alone cannot approve Implement or start Review.

### One conversation, several stints

Keep the [stage timeline](../../docs/adr/0038-the-work-item-conversation-is-a-timeline-of-stages.md). In Implement, show ticket progress, blockers, active count, waits, failures, pending merges, conflicts and verified results alongside the selected ticket’s exchanges. Keep earlier attempts inspectable. Identify the ticket and stint on each attention item, including a stint resolving a conflict. Keep the other requests reachable when selection changes.

Route replies, queued messages, interruptions and settings by stint identity. Bind decisions to the originating request even across selection changes or reconnects. Reject stale targets. Changing settings follows the usual timing for the selected stint and applies to future starts under [decision 0036](../../docs/adr/0036-the-developer-chooses-a-model-and-the-model-decides-the-agent.md). Leave other open stints and their requests untouched. Never raise permissions automatically.

Interrupting a turn leaves that stint open for a reply without checkpointing. A failed start, failed stint or unresolved ending pauses that ticket for explicit retry. Preserve its work and checkpoint when safe. Its dependants wait, while independent tickets may start, finish and merge.

### Conflict and recovery

On a conflict, pause new ticket starts and further merges for this work item. Show the ticket, both branches, conflicting paths, progress and ways to recover. Preserve the original work item and ticket commit IDs. Already running ticket stints may finish and checkpoint on their own branches. Keep their merge order.

Allow **one automatic resolution attempt per conflicted merge**. Wait for a free place within the same five. Start a separate Implement stint in the work item worktree with the work item’s current model and permission level. Limit its brief to this merge. It can ask questions. Its checkpoint completes the merge with both original parents.

Resume the remaining authorized work automatically only when Git confirms both original commits are in the work item branch history, the merge is complete, the work item worktree is clean and the ticket is resolved there. Apply the same verification to manual resolution. On failure, abandonment or unverifiable results, preserve the work, explain which condition failed and wait for explicit retry or manual resolution. Never loop automatically.

On [server restart](../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md), reconcile recorded scope and round membership, starts, stints, checkpoints, pending merges and resolution attempts against the actual worktrees and Git history before dispatching. Resume eligible unfinished stints in place under existing recovery safeguards. Count them before filling places. Recognize merges that landed before their result was recorded. Preserve pauses and the automatic attempt limit. If ownership or progress is uncertain, explain the block and avoid duplicate writers, starts, checkpoints or merges.

## Testing Decisions

Exercise the project server through its existing requests, project snapshots, live updates and stint history. Follow the ticket sequence, restart and conflict resolution tests with a controllable fake ACP agent and real Git repositories, worktrees and merges. Assert observable events, files and commit ancestry. Control when agents finish instead of relying on elapsed time.

### Exit walkthrough

Reproduce the ten-ticket graph in a temporary local Markdown project with each ticket initially marked `ready-for-agent`. Keep exact counts and statuses in fixtures. Use distinct changes for the clean run and competing edits to the same line for the conflict runs.

| Ticket | Blocked by |
|---|---|
| 01 | none |
| 02 | none |
| 03 | none |
| 04 | none |
| 05 | 01, 02 |
| 06 | 04, 05 |
| 07 | none |
| 08 | 06, 07 |
| 09 | 07 |
| 10 | 03, 08, 09 |

1. **All tickets.** Hold 01, 02, 03, 04 and 07 open together. Verify five distinct stints, worktrees and branches. Resolve 07 locally and hold its merge. Verify 09 waits. Merge 07 first and observe 09 start from the updated tip while the other four remain open. Verify 05 waits for both 01 and 02. Follow every edge through 10. Check all ten results and commits on the work item branch, safe cleanup, an unchanged main checkout and one unapproved Implement gate.
2. **Capacity and scope.** With six independent tickets, hold five open including waits for a reply and permission. Verify the sixth waits until one ends. Repeat with a frozen round of six and a seventh blocked by 01. After 01 merges, 06 can start and 07 stays out. On the ten-ticket graph, a single round stops after the initial five. Authorization for 07 alone starts neither its peers nor 09.
3. **Independent failure.** Fail 01 after an edit. Let 07 merge and 09 run while 05 waits. Retry 01 explicitly and verify its prior work and brief. Inspect 05’s brief for both blocker handoffs and checkpoint references. Check completion ordering, simultaneous finishes, duplicate requests and retention of an unsafe worktree.
4. **Conflict.** Force a conflict with other stints still active. Verify the pause, capacity limit and queued completions. Demonstrate automatic resolution and continuation. Repeat with a failed attempt. Inspect the stopped state, evidence and recovery choices. Verify that a dirty tree, a missing parent or an unresolved ticket prevents continuation. Demonstrate verified manual recovery.
5. **Restart.** Restart with open and waiting stints, after checkpoint but before merge, after merge but before recording success and during conflict recovery. Compare scope, stint identities, requests, commit history and merge order before and after. Verify no duplicate starts or merges, no extra automatic resolution attempt and no expansion of limited approvals.

Record ticket starts and finishes, peak unfinished count, branch tips, merge order and recovery outcomes. Exit requires the demonstrated scenarios, a peak of five with no sixth concurrent stint, and **the maintainer’s acceptance of the walkthrough**. Record the maintainer’s verdict separately.

### Conversation and regression coverage

Use the existing conversation behaviour tests to switch between simultaneous requests, queue a reply, interrupt one stint, change settings and reconnect. Check the actual recipients and remaining requests. In Playwright, verify keyboard access, visible focus, readable long paths and reachable recovery choices at 1440, 1024, 768 and 390 CSS px in English and Simplified Chinese, with both colour schemes at 1440 and 390. Retain screenshots. Verify GitHub Issues still runs sequentially and other stages retain their existing gates.

## Out of Scope

Parallel GitHub Issues tickets, parallel work in other stages, a configurable concurrency limit, a separate conversation per ticket, automatic gate approval, publishing branches and changes to Review or [Ship conflict resolution](../../docs/adr/0040-the-agent-resolves-merge-conflicts-in-review.md).

## Further Notes

The five-stint limit applies independently to each work item. A [ticket round](../../GLOSSARY.md) can contain more than five tickets. Its size describes what the developer authorized, while the limit describes how much can run at once.
