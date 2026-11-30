<!-- SPDX-License-Identifier: Apache-2.0 -->
# Conversation surface

Status: ready-for-agent

Milestone: [M22 · Conversation surface](../../docs/plan.md#m22--conversation-surface--l)

## Problem Statement

Answering two Clarify questions on Desktop shell took three stints. Each time the agent asked a question, its turn ended, Stintwork collected a handoff, and the developer had to put the answer in a note and start another stint. During a stint, a stream of thoughts, commands and edits also made it hard to find the agent's question. [v0.3 interaction baseline](../../docs/research/2026-11-29-v03-interaction-baseline.md)

## Solution

Opening a work item opens its conversation. The developer reads what the agent says, replies from the composer and handles permission requests where they arise. Steps expand when the developer wants to inspect the work behind a message. The spec, tickets and committed diff are within reach in a right panel. **M22 exits when the developer completes Feature Clarify in one stint**, from starting it through approving the gate, entirely in this surface. [ADR 0025](../../docs/adr/0025-the-work-item-conversation-is-the-primary-surface.md) · [ADR 0028](../../docs/adr/0028-keep-stints-open-across-replies.md)

## User Stories

1. As a developer opening a work item, I want to see its stints in order with the agent, stage and optional ticket named, so I can tell who did what.
2. As a developer starting Clarify, I want to review the brief and use or override the stage's agent from the conversation, so I can start work where I will follow it.
3. As a developer answering a question, I want my reply to reach the same agent in the same stint, so it can use the answer immediately.
4. As a developer writing while the agent works, I want to see which replies are queued, so I know whether the agent has received them.
5. As a developer following a stint, I want to read messages and plans, then expand the steps between messages to inspect a command, its result or a reported edit.
6. As a developer considering a permission request, I want to inspect it and answer inline, so I can see what the agent does next.
7. As a developer checking the agent's work, I want to read the current spec, inspect a ticket and compare committed changes while keeping my place in the conversation.
8. As a developer returning to a work item, I want to see earlier stints and rejoin the active one, so I can tell what already happened and what still needs me.
9. As a developer finishing Clarify, I want to read the handoff, decide each proposed change to project memory and approve Clarify when its conditions are met.

## Implementation Decisions

**Opening and reading.** Use the existing work item entry points, including Pipeline, Overview and Jump to. A new work item in Clarify offers the existing brief preview and manual start from the conversation. Opening an active work item reconnects to its stint. Each stint gets a segment in chronological order, oldest first, including repeated stints on the same stage. The divider names the agent, stage and ticket when present. The handoff and checkpoint close the segment. Keep existing review, checks and work item actions reachable.

**Messages and steps.** Developer and agent messages stay visible in order. Keep plans readable with their current progress. Fold each consecutive run of agent-reported thoughts, tool calls and file edits into a collapsed group of steps as events arrive. A message or permission request ends the group. Expand it with the keyboard or pointer to see reported thoughts, command status and output, and file paths or edit details when supplied. Updates to a tool call update its step in place. Use the same grouping for live output and replay, including older stint logs.

**Replies.** Send to the active stint in its existing ACP session, with the original brief and permission level. An ordinary end of an agent turn leaves the stint waiting for a reply. Show that state distinctly from working or waiting for permission. While the agent is busy, acknowledge each submission as queued and deliver the replies in submission order, one turn at a time. A reply cannot interrupt a turn or answer a permission request. Scope each submission to its stint so switching work items, refreshing or retrying cannot deliver it twice or to another agent.

**Finishing.** For M22, the developer chooses **Finish stint** once the agent is waiting and the queue is empty. The agent can say it is ready to finish. Only the developer triggers normal completion. Explain an unavailable Finish action while work, replies or a permission decision are pending. Once finishing begins, close the composer to further replies, collect the handoff in the same session and checkpoint once. A clean worktree records its existing HEAD. Repeated clicks or reconnects yield the same result. Stop and failure retain their existing end states and checkpoint handling. Show missing handoff or checkpoint evidence and any undelivered reply explicitly. [ADR 0004](../../docs/adr/0004-checkpoint-commit-when-a-stint-ends.md)

**History and recovery.** Extend the work item's existing local JSONL stint history to cover developer messages and their delivery state. The server owns delivery across window closes and reconnects. A stint waiting for a reply is unfinished at shutdown. On supported recovery, resume the same session and preserve that waiting state. Never silently resend a reply whose delivery is uncertain. Show that uncertainty so the developer can decide whether to send it again. Use the existing interrupted/checkpoint fallback when recovery fails. [ADR 0012](../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

**Decisions in the conversation.** Show each permission request outside the folded steps with the agent's supplied choices, request details and outcome. Answer through the existing live request, including requests during handoff collection. Historical requests are read-only, and recovered requests become actionable only when the agent renews their live binding. After the checkpoint, show each memory proposal next to its originating stint, including the path, diff and existing Accept and Reject actions. Keep the warning that rejection restores the whole file to the stint's base. Inline decisions update the same attention items as Needs you.

**Gate.** Show the Clarify gate below the stint with the output, outstanding conditions and the action needed for each. Once the handoff is present and all gate conditions, including memory-proposal decisions, are satisfied, the developer can approve here. Use the existing gate write to record who approved, when and at which commit, and advance the work item to Spec. Display the approval in the conversation. Starting a Spec stint remains a separate action in M22.

The gate also shows the handoff's Unresolved items above the approval action. While any remain, approval asks the developer to confirm that they were read and need no answer in this stage, and the confirmation is recorded with the approval. Approving never dismisses an unresolved handoff silently: each Needs you item it clears stays readable in the conversation. In v0.3 a Clarify stint's five questions and a Spec stint's open finish rule sat only in their handoffs, and approving each gate cleared them from Needs you without showing them.

**Right panel.** Spec and Tickets read from the configured tracker. For local Markdown, use the work item's worktree once one exists. For GitHub, use the existing parent and sub-issue data with its freshness state. Diff uses the existing comparison from the merge base with the main branch to the work item branch's committed HEAD. Identify the compared revision and refresh when HEAD changes. Uncommitted agent-reported edits appear in the steps. Distinguish an empty diff from an unavailable worktree or failed read, and preserve existing hidden-content handling. At narrow widths the panel opens as a sheet and closing it returns the developer to the conversation. [ADR 0009](../../docs/adr/0009-work-item-files-come-from-its-worktree.md) · [ADR 0013](../../docs/adr/0013-github-issues-tracker.md)

## Testing Decisions

### M22 exit walkthrough

1. Open a Feature work item in Clarify and start one stint with a signed-in agent from its conversation. Note the work item, stint ID and starting commit.
2. Answer the agent's first question in the composer. Send a follow-up while the agent is working. Observe it first queued and then received. The agent uses both answers in the same stint. No handoff or checkpoint occurs between them.
3. Answer a live permission request inline. Expand the surrounding steps to inspect the command and the agent's reported edit to project memory. Open Diff before that edit is committed and verify it still shows the previous committed revision.
4. Choose **Finish stint**. Read the handoff and verify its checkpoint on the work item branch. Inspect the committed change in Diff. Review each memory proposal inline and verify the gate explains what is pending until the last decision.
5. Approve Clarify in the conversation. Verify the approval in the work item's workflow record, the current stage of Spec and a history containing exactly one Clarify stint for this walkthrough. Record the checkpoint and approval commits. The walkthrough ends at developer approval.

### Repeatable checks

- Extend the existing project-server tests with a fixture worktree and fake ACP agent. Drive replies, permission, Finish and gate approval through the public actions. Inspect the resulting history, workflow record and Git commits. Exercise two queued replies, a repeated submission, repeated Finish, Stop, and restart both while waiting and with a reply in flight.
- In the browser fixture, stream a message, consecutive steps, a permission request, more steps and a closing message. Check ordering, keyboard disclosure, permission delivery and replay after refresh. Exercise acceptance and rejection of checkpoint-derived proposals. Switch between two work items with different specs, tickets and diffs and verify each panel follows its work item.
- Apply the project's real-browser checks at 1440, 1024, 768 and 390 px in English and Simplified Chinese, with both colour schemes at 1440 and 390 px. Verify that long output stays inside its scroll area, the composer and pending decisions remain reachable, and closing the narrow panel restores focus. [Frontend guide](../../docs/agents/frontend.md)

## Out of Scope

M23 owns automatic stage starts, change requests sent at a gate, ticket scheduling and review-to-fix stints. M24 owns the stage-grouped sidebar, Needs you badges and Pipeline redesign. M22 uses the shared desktop and browser UI, Stintwork's Variant D visual language and its existing project state. Any implementation adapted from the pinned reference follows the project's attribution rules. [Milestone plan](../../docs/plan.md#v04) · [ADR 0026](../../docs/adr/0026-adapting-t3-code-source.md)
