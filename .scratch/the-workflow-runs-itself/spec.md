<!-- SPDX-License-Identifier: Apache-2.0 -->
# The workflow runs itself

Status: ready-for-agent

Milestone: [M23 · The workflow runs itself](../../docs/plan.md#m23--the-workflow-runs-itself--l)

## Problem Statement

In the v0.3 baseline, taking a Feature from creation through its first resolved ticket took 55 developer actions, including 13 to schedule stints. M22 lets the developer answer and approve inside one conversation, but starting the next stage and each ticket remains separate work. [M20 baseline](../../docs/research/2026-11-29-v03-interaction-baseline.md) · [M22 decision](../../docs/adr/0029-stop-interrupts-the-turn-approving-closes-the-stint.md)

## Solution

A deterministic project-server orchestrator advances the workflow after a developer authorizes it, stopping at gates and whenever the developer is needed. It runs without an open window, records its decisions in the conversation and preserves them across restart. **M23 exits with a Feature taken from creation through local merge, measuring the developer's actions against M20.** [Decision](../../docs/adr/0033-advance-the-workflow-between-developer-gates.md)

## User Stories

1. As a developer creating a work item, I want to create it and start its first stage in one action, so I can begin the conversation immediately.
2. As a developer approving a gate, I want the action to name the next stage and agent and start it, so I need not schedule another stint.
3. As a developer returning to a conversation, I want to see what started and why, including its brief, so I can follow work done while the window was closed.
4. As a developer whose server restarts, I want authorized work to resume once, so neither a duplicate stint nor an unsolicited start appears.
5. As a developer using a chosen agent, I want automatic starts to reuse model settings and this work item’s permission level, so the agent works as I expect.
6. As a developer whose agent needs setup or whose start fails, I want the approval retained and an actionable failure with Retry, so I can continue without approving again.
7. As a developer approving Tickets, I want eligible tickets implemented one at a time in dependency order, so each has its own stint and checkpoint.
8. As a developer whose ticket remains unresolved or blocked, I want the sequence to pause with its reason and continuation action, so I can intervene.
9. As a developer stopping or replying to an agent, I want the sequence to respect that intervention, so it never runs ahead of me.
10. As a developer receiving Review findings, I want one automatic fix and re-review when an implementation stage exists, so routine corrections do not need scheduling.
11. As a developer reviewing remaining findings, memory proposals and Unresolved items from all stints, I want to decide them together at the gate, so nothing is silently accepted.
12. As a developer using any built-in or custom workflow, I want its YAML stages and gates honored, so automation follows the workflow I chose.
13. As a developer reaching Ship, I want publishing and merging to remain my decisions, so automation cannot ship my work.

## Implementation Decisions

| When | The workflow does | The developer sees |
|---|---|---|
| Create a work item | Create and start its YAML first stage with the chosen model and its agent. If it has no skill, present its gate or actions. | **Create and start &lt;first stage&gt;**, naming the model when applicable; the conversation opens. |
| Approve a manual, spec or tickets gate | Close any open stage stint, preserve completed ticket stints, collect outstanding decisions and approve; start the next stage. | One approval banner names the next stage and agent, with handoffs, memory proposals, Unresolved items and gate conditions. |
| Approve an evidence gate | Apply the same close and approval action with Review evidence and freshness conditions; start the next stage. | Findings, checks, risky paths and other evidence alongside outstanding decisions in the banner. |
| Reach a merge gate | Start no agent for a no-skill Ship stage; wait for explicit Ship actions. | Reviewed commit, destination and the existing local or GitHub Ship actions. |
| A ticket resolves | After a normal settled turn, collect the handoff, checkpoint and start the next eligible ticket, including when the ticket stint was started by hand. | A gate card records the result and next ticket. |
| A ticket remains unresolved | Leave its stint open and wait. | The reason and a way to reply to the same stint. |
| No ticket is eligible but some remain unresolved | Pause until the tracker is corrected and the developer chooses Resume. | Blocked, deferred, unknown or cyclic dependencies and the action needed. |
| The last ticket resolves | Finish its stint unattended and checkpoint; wait at the Implement gate. | The approval banner with no open stint. |
| Initial Review finishes with findings | If an implementation stage exists, send all open findings to one fix stint in Review using the work item’s chosen model and agent. Otherwise wait at the evidence gate. | The findings and the automatic fix, or an explanation and finding-decision actions if no implementation stage exists. |
| Initial Review finishes without findings | Wait at the evidence gate; do not start a fix. | The empty findings report and remaining evidence conditions. |
| A fix finishes | If its handoff has no Unresolved items, run configured checks and one re-review against its checkpoint; otherwise stop at the Review gate. | The handoff and, when unresolved, the items and actions to address them. |
| Re-review finishes | Wait at the Review gate; do not automatically run a second fix. | Its findings and evidence; the developer may decide findings or send them back for another fix. |
| Stop | Cancel the current turn, keep the stint open and pause the sequence. | The stopped turn and composer. |
| Reply after Stop | Continue the same stint; after its next normal settled turn, evaluate the sequence again. | The reply and resulting work; no separate Resume control. |
| A stint is ended without approval or fails | Pause; do not count it as unattended success. | The reason and an explicit Retry or Resume action to start or continue work. |
| A start fails | Keep creation or approval and its start intent; do not approve again. | The failure and Retry for that intent. |
| The agent needs login or preparation | Wait without losing the authorized intent. | The reason, login or setup action and Retry. |
| The server restarts | Reconcile recorded intent, stint history, process ownership and close progress; resume authorized work once or pause if uncertain. | Recovered progress or an explanation and recovery action. |

**Gate decisions.** One approval action supports a single open or finished stage stint and multiple finished ticket stints. Since the previous gate, show every undecided memory proposal and every unconfirmed handoff Unresolved item, associated with its originating stint. Finishing unattended and starting another ticket neither accept proposals nor confirm Unresolved items. Preserve M22's confirmation, preview, changed-proposal and checkpoint safeguards. Approval closes an open stint only when no turn, reply, question, plan or permission is pending; newly discovered decisions pause the flow. Review retains finding decisions, configured checks, risky-path acceptance and commit-bound freshness rules. When failed checks are the only unmet condition, the developer may approve with a non-empty reason; the approval commit and conversation record the failed check names, their commits and the reason. [Decision 0034](../../docs/adr/0034-approve-review-over-failed-checks-with-a-reason.md). A rejection that changes reviewed files can make evidence stale and must require fresh evidence before approval.

**Shared memory files.** Later stints start at the then-current HEAD; the existing reader compares each stint's base with its checkpoint and creates a proposal per stint and path. For a file changed by several stints, show each stint's diff and the combined before/after, grouped as one file decision. Accept records each undecided proposal as accepted. Reject records them as rejected and restores the whole file to its state before the earliest grouped change, removing later grouped changes too; warn with that effect before confirmation. Never overwrite a separately accepted change or an intervening change not included in the group: stop and ask the developer to reconcile the file, then refresh the preview and decisions. Retain earlier recorded decisions and recheck hashes before applying any restore.

**Unattended completion.** A ticket stint finishes only if its ticket is resolved in the configured tracker; a Review or fix stint needs no ticket status. In each case the agent's turn must have ended normally, with no queued reply or outstanding question, plan or permission. Ending a Review stint collects its handoff and commit-bound findings report; a missing or invalid report stops at the gate with its reason and Retry. Ending a fix collects its handoff. Never infer completion from a phrase in a message. At ordinary developer gates the open stint stays open for approval and M22's close flow. [Checkpoint decision](../../docs/adr/0004-checkpoint-commit-when-a-stint-ends.md) · [M22 decision](../../docs/adr/0029-stop-interrupts-the-turn-approving-closes-the-stint.md)

**Review and send-back.** The initial Review gets at most one automatic fix and re-review. Developer send-back uses the same fix-in-Review behavior and does not reopen Implement or invalidate its approval. Preserve already recorded sent-back decisions, notes, stage and approvals as historical facts; do not rewrite or automatically start work for older records. A developer may explicitly continue an existing sent-back work item from its recorded stage. Distinguish fix stints from Review stints when selecting the latest report: a fix in Review is not itself a review report. A new re-review supplies current evidence; prior reports and decisions remain history, not automatic acceptance of new findings.

**Authorization and recovery.** One deterministic project-server orchestrator acts on recorded creation/start, approval and unattended-finish events, not timers or window opening. Existing and GitHub-discovered work items remain inert until their first developer-started stint. Before an effect, durably record its cause, work item, stage, ticket or findings, effective settings and stable start identity. Serialize actions per work item, including two windows, repeated approval, Retry and approval racing a failing start. Reconcile crashes before and after approval, launch and completion; never start a second stint while the first may exist, repeat an approval or checkpoint, or silently resend an uncertain reply. Pause for recovery if ownership or delivery is uncertain. [Recovery decision](../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

**Settings and presentation.** The work item’s chosen model determines the agent for every start. Without a choice, use the stage’s configured agent. Creation defaults to the project’s last-used model, then the first stage’s configured agent’s default model. Model, effort and speed otherwise come from the agent’s most recent stint in this work item, then its most recent in the project, then defaults. [Decision](../../docs/adr/0036-the-developer-chooses-a-model-and-the-model-decides-the-agent.md) Permission level comes from this work item's most recent stint with any agent, otherwise the project setting; a composer change counts. Persist effective choices server-side rather than relying on browser storage. If the model is no longer offered, use the agent default and say so; never automatically raise permission. Automatic starts skip brief preview but keep the brief readable in the conversation. Gate cards record causes, transitions, agent, ticket, pauses and failures using M22's stage divider and approval banner, not a third surface.

**Workflow and safety.** Derive ordering, skill, gate and agent from YAML for Feature, Bug, Quick and custom workflows, with no workflow-name special cases. Use ticket sequencing for an implementation stage with tickets and a stage stint for one without tickets. If tracker evidence is unavailable, pause rather than guess. Automatic starts never push, open a pull request, merge or raise permission; Ship's actions require the developer.

## Testing Decisions

Drive the project server's public actions with the fake ACP agent and a fixture tracker and worktree; inspect durable intents, conversation history, tracker, approvals and checkpoints. Cover single-stint and multiple-ticket gate approval, all outstanding handoffs and proposals, two stints changing one memory file, grouped rejection and protected accepted changes, evidence freshness after rejection, a Review with no findings, an evidence gate without an implementation stage, both send-back paths and historical sent-back records. Cover crash before and after intent, approval, process launch and completion; duplicate approval, two windows, approval while the next start fails, retry and restart mid-sequence. Verify unresolved tickets, deferred and cyclic or unavailable dependencies, Stop, replies, ending without approving, one fix and re-review, and the developer's choice after remaining findings. Check stale model fallback, unavailable login, settings precedence, no permission escalation and no unsolicited starts for old or GitHub-discovered work items. Exercise all built-in workflows and a custom YAML workflow, including a no-skill Ship stage. Browser specs cover creation, approval label, brief, gate records, pause, failure and Retry across refresh and two windows.

### M23 exit walkthrough

In a real project, create a Feature and start Clarify in one action; answer its questions, approve each gate, observe tickets run in order and the Review/fix path when applicable, and explicitly merge locally at Ship. Record work item, agent settings, stints, checkpoints, approvals, findings, checks and merge commit. Count every click, keypress, typed submission and dialog choice from creation through the first resolved ticket, including navigation, permissions, memory decisions and recovery, using M20's method; compare that subtotal with 55. Separately count through local merge, and identify each action beyond one per gate plus Clarify answers. Record failures and extra decisions rather than excluding them. M20's 100–150 through-merge figure was an estimate, not a measured baseline.

## Out of Scope

Automatic merge, push or pull request creation; parallel stints on one work item; repeated automatic fix rounds; a visual workflow editor; and M24's sidebar and Pipeline redesign. GitHub Ship remains subject to its existing explicit publish, pull request and merge decisions.
