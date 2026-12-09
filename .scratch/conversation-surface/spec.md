<!-- SPDX-License-Identifier: Apache-2.0 -->
# Conversation surface

Status: ready-for-agent

Milestone: [M22 · Conversation surface](../../docs/plan.md#m22--conversation-surface--l)

## Problem Statement

Answering two Clarify questions on Desktop shell took three stints. Each time the agent asked a question, its turn ended, Stintwork collected a handoff, and the developer had to put the answer in a note and start another stint. During a stint, a stream of thoughts, commands and edits also made it hard to find the agent's question. [v0.3 interaction baseline](../../docs/research/2026-11-29-v03-interaction-baseline.md)

## Solution

Opening a work item opens its conversation. The developer reads what the agent says, replies from the composer and handles requests in the composer area. Folded work expands when the developer wants to inspect what happened behind a message. The spec, tickets and committed diff are within reach in a right panel. **M22 exits when the developer completes Feature Clarify in one stint**, from starting it through approving the gate, entirely in this surface. [ADR 0025](../../docs/adr/0025-the-work-item-conversation-is-the-primary-surface.md) · [ADR 0028](../../docs/adr/0028-keep-stints-open-across-replies.md) · [ADR 0029](../../docs/adr/0029-stop-interrupts-the-turn-approving-closes-the-stint.md)

## User Stories

1. As a developer opening a work item, I want to see its stints in order with the agent, stage and optional ticket named, so I can tell who did what.
2. As a developer starting Clarify, I want to review the brief and use or override the stage's agent from the conversation, so I can start work where I will follow it.
3. As a developer answering a question, I want my reply to reach the same agent in the same stint, so it can use the answer immediately.
4. As a developer writing while the agent works, I want to see which replies are queued, so I know whether the agent has received them.
5. As a developer following a stint, I want to read messages and plans, then expand the steps between messages to inspect a command, its result or a reported edit.
6. As a developer considering a permission request, I want to inspect it and answer in the composer area, so I can see what the agent does next.
7. As a developer checking the agent's work, I want to read the current spec, inspect a ticket and compare committed changes while keeping my place in the conversation.
8. As a developer returning to a work item, I want to see earlier stints and rejoin the active one, so I can tell what already happened and what still needs me.
9. As a developer finishing Clarify, I want to read the handoff, decide each proposed change to project memory and approve Clarify when its conditions are met.

## Implementation Decisions

**Opening and reading.** Use existing work item entry points, brief preview and manual start. Reconnect to an active stint. Port the reference timeline row model and scroll behaviour: one chronological conversation opens at the latest row, follows output unless the developer scrolls up, and offers jump to latest. Each stint opens with its brief as a developer bubble, under one slim divider (stage, agent, time). A finished turn folds into one "Worked for" row that hides its steps and intermediate messages; keep final messages visible, telemetry out of the timeline and failed preparation as a single expandable row. Keep handoffs compact and review, checks and actions reachable.

**Messages and steps.** Show developer replies as right-aligned bubbles and agent messages as the main text. Expand work to inspect reported thoughts, commands, output and edits. Apply the same row model to live output and replay, including older logs. Localize coded preparation failures.

**Replies.** Send to the active stint in its existing ACP session, with the original brief and permission level. An ordinary end of an agent turn leaves the stint waiting for a reply. Show that state distinctly from working or waiting for permission. While the agent is busy, acknowledge each submission as queued and deliver the replies in submission order, one turn at a time. A reply cannot interrupt a turn or answer a permission request. Scope each submission to its stint so switching work items, refreshing or retrying cannot deliver it twice or to another agent.

**Finishing.** Stop in the composer cancels the current ACP prompt turn and leaves the stint open for a reply. A less prominent end-without-approving action ends it as stopped, with its existing handoff and checkpoint handling. For a manual gate, the developer closes the stage with **Approve and move to <next stage>** while the stint is waiting or after it has finished or stopped. The flow collects the handoff in the developer's language and checkpoints once, then applies memory decisions and approves the gate. A clean worktree records its existing HEAD. Show each step and any missing evidence; retries and reconnects must not repeat completed steps. Explain blockers and preserve queued replies. [ADR 0004](../../docs/adr/0004-checkpoint-commit-when-a-stint-ends.md) · [ADR 0029](../../docs/adr/0029-stop-interrupts-the-turn-approving-closes-the-stint.md)

**History and recovery.** Extend the work item's existing local JSONL stint history to cover developer messages and their delivery state. The server owns delivery across window closes and reconnects. A stint waiting for a reply is unfinished at shutdown. On supported recovery, resume the same session and preserve that waiting state. Never silently resend a reply whose delivery is uncertain. Show that uncertainty so the developer can decide whether to send it again. Use the existing interrupted/checkpoint fallback when recovery fails. [ADR 0012](../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

**Decisions in the conversation.** The composer stays at the bottom of an open stint; waiting for a reply is its resting state, not a request. Questions, plans and the stage-close card stack directly above it. A permission is answered on the step that asked for it. Needs you lists them in one order and opens the selected one. Decisions leave read-only timeline records. Preserve live permission bindings, including during handoff; recovered requests are actionable only when renewed. The close card shows memory proposals as a checklist accepted by default; unchecking rejects and warns that rejection restores the whole file to the stint's base. Proposals currently derive from the checkpoint diff, so the card pauses for decisions on proposals discovered after handoff and checkpoint. Never silently accept newly discovered proposals.

**Gate.** The close card shows outstanding conditions and Unresolved items, with confirmation inside the card. It records the confirmation and uses the existing gate write to record who approved, when and at which commit, then advances to the next stage. A failure shows the failed step and retry resumes without repeating completed steps. Starting the next stage remains separate in M22.

**Questions.** Advertise ACP form elicitation and show structured questions with options, single or multiple selection, Other and question progress in the request area. Record questions and answers in the stint log and replay them. A question pending at restart is expired unless the agent renews it. Briefs for question-asking stages ask for options and a recommended choice. Probe real Codex and Claude, including Codex modes, before claiming support for a particular agent.

**Agent language.** Sync the interface language setting to a project-local preference and record it with each stint. Briefs, replies and handoff requests tell the agent to speak to the developer in that language and explain the stage-close action. Developer-facing handoff headings use that language while parsing remains reliable; project artifacts follow their own conventions. Default to English when no preference exists.

**Right panel.** Spec and Tickets read from the configured tracker. For local Markdown, use the work item's worktree once one exists. For GitHub, use the existing parent and sub-issue data with its freshness state. Diff uses the existing comparison from the merge base with the main branch to the work item branch's committed HEAD. Identify the compared revision and refresh when HEAD changes. Uncommitted agent-reported edits appear in the steps. Distinguish an empty diff from an unavailable worktree or failed read, and preserve existing hidden-content handling. At narrow widths the panel opens as a sheet and closing it returns the developer to the conversation. [ADR 0009](../../docs/adr/0009-work-item-files-come-from-its-worktree.md) · [ADR 0013](../../docs/adr/0013-github-issues-tracker.md)

## Testing Decisions

### M22 exit walkthrough

1. Open a Feature work item in Clarify and start one stint with a signed-in agent from its conversation. Note the work item, stint ID and starting commit.
2. Answer the agent's first question, using the structured question panel if the probe shows the agent can send one. Send a follow-up while it works and observe it queued and received in the same stint. Exercise composer Stop on a working turn, verify the stint remains open, and continue with a reply. No handoff or checkpoint occurs between replies.
3. Answer a live permission request on the step that asked for it. Expand steps to inspect a command and reported project-memory edit. Before checkpoint, Diff still shows the previous committed revision.
4. While the agent waits, choose **Approve and move to Spec**. Review the handoff and any newly discovered memory proposals in the same card, change the default decisions if desired, and confirm Unresolved items there. Observe the steps through checkpoint and approval and inspect the committed Diff.
5. Verify the approval in the workflow record, the current stage of Spec and exactly one Clarify stint for this walkthrough. Record checkpoint and approval commits. End at developer approval. The coordinator compares captures of the same scenes from the reference dev replay agent and Stintwork side by side before merge and records the result.

### Reference parity

Before merge the coordinator plays the reference dev replay transcripts (showcase, todo-list, approval, question, multi-turn, command-output) through the reference app and through Stintwork, whose agent registry points at the reference replay agent. Compare the same moments side by side at 1440 en light and 390 zh-CN dark, and record every difference as fixed, deliberate (with the reason) or out of scope.

### Repeatable checks

- Extend the existing project-server tests with a fixture worktree and fake ACP agent. Drive replies, permission, turn Stop and stage close through the public actions. Inspect the resulting history, workflow record and Git commits. Exercise two queued replies, a repeated submission, repeated close, turn Stop, abandon, and restart both while waiting and with a reply in flight.
- In the browser fixture, stream a message, consecutive steps, a permission request, more steps and a closing message. Check ordering, keyboard disclosure, request selection, permission delivery and replay after refresh. Exercise acceptance and rejection of checkpoint-derived proposals in the close card, including retry and recovery. Switch between two work items with different specs, tickets and diffs and verify each panel follows its work item.
- Apply the project's real-browser checks at 1440, 1024, 768 and 390 px in English and Simplified Chinese, with both colour schemes at 1440 and 390 px. Verify that long output stays inside its scroll area, the composer and pending decisions remain reachable, and closing the narrow panel restores focus. [Frontend guide](../../docs/agents/frontend.md)

## Out of Scope

M23 owns automatic stage starts, change requests sent at a gate, ticket scheduling and review-to-fix stints. M24 owns the stage-grouped sidebar, Needs you badges and Pipeline redesign. M22 uses the shared desktop and browser UI, Stintwork's Variant D visual language and its existing project state. Any implementation adapted from the pinned reference follows the project's attribution rules. [Milestone plan](../../docs/plan.md#v04) · [ADR 0026](../../docs/adr/0026-adapting-t3-code-source.md)
