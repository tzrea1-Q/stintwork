<!-- SPDX-License-Identifier: Apache-2.0 -->
# Advance the workflow between developer gates

Accepted by the maintainer for M23; updated for M22's stage-close decision.

In M20, scheduling stints took 13 developer actions by the end of the first ticket. Approving the Tickets gate should be enough to start work on every eligible ticket. The developer stays involved when an agent needs an answer and when the work reaches a gate. [Conversation decision](0025-the-work-item-conversation-is-the-primary-surface.md) · [M20 action log](../research/2026-11-29-v03-interaction-baseline.md)

**Starting work.** Creation offers **Create and start &lt;first stage&gt;**, names its model, opens the conversation and starts the first stint. An existing work item, including one discovered through GitHub, waits for the developer to start its first stint. After that, approving a gate records the approval and starts the next stage with the work item’s chosen model and its agent. A stage’s configured agent applies only when there is no choice; see [ADR 0036](0036-the-developer-chooses-a-model-and-the-model-decides-the-agent.md). Gate cards record these decisions, including which agent and ticket are starting. A developer who sends a change request at a gate continues work on that stage.

**Finishing and gates.** At an ordinary developer gate, an open stint stays open until approval collects its handoff, checkpoints and approves, as in [M22's decision](0029-stop-interrupts-the-turn-approving-closes-the-stint.md). One approval action also handles stages with several already finished ticket stints, and evidence gates. It presents every undecided memory proposal and unconfirmed Unresolved item from stints since the previous gate; unattended finishing accepts or confirms neither. Review retains its findings, checks and other evidence and freshness conditions. Ship retains its explicit actions. [Checkpoint decision](0004-checkpoint-commit-when-a-stint-ends.md)

Between Implement tickets, after a fix, and after a Review or re-review turn, the server may finish unattended when the turn ended normally and no reply, question, plan or permission is outstanding. A ticket stint also requires its ticket to be resolved in the tracker. Otherwise it remains open for the developer to reply. Finishing collects its handoff and checkpoints once; for Review it also collects the findings report. Missing or invalid findings stop at the gate with a reason and Retry.

**Implement.** Start one stint for the first unblocked `ready-for-agent` ticket in dependency order, breaking ties by ticket number. A manually started ticket joins the same sequence. A deferred ticket can stay parked while independent ready tickets run. After each resolved ticket, including the last, finish its stint unattended and checkpoint; after the last, show the Implement gate with no open stint. An unresolved ticket waits for a reply. Stop pauses the sequence; a reply continues the same stint and the sequence after a normal settled turn. No eligible ticket, a failed stint or an end without approval pauses with an explicit continuation action. The Implement gate still requires all tickets to be resolved.

**Review.** Send all open findings from the initial review together to one fix stint using the work item’s choice, keeping the work item in Review and preserving Implement approval. If the fix handoff has no Unresolved items, run configured checks and one re-review against the fix checkpoint; otherwise stop at the Review gate with the handoff. A review with no findings goes to the gate without a fix. If the new review still has findings, show them on the Review gate card; the developer decides whether to send another fix. Developer send-back also starts a fix in Review. Existing sent-back records remain historical and do not authorize a new start. If no implementation stage exists, show the findings and decisions at the evidence gate instead of starting a fix.

Failed checks may be approved with a reason under [decision 0034](0034-approve-review-over-failed-checks-with-a-reason.md); the remaining Review gate conditions still apply.

[ADR 0043](0043-review-fixes-what-it-finds.md) supersedes the matching Review wording for fixes and re-reviews.

[ADR 0039](0039-approving-review-accepts-what-is-left.md) supersedes the matching Review gate wording for undecided findings.

**Ship.** Approving Review shows a Ship card with the reviewed commit and merge destination. For a local merge, **Merge locally** is the developer's single Ship decision. On the GitHub path, publishing the branch and opening the pull request require explicit approval. The existing pull request checks and merge confirmation apply. [Ship flow](../getting-started.md#10-merge-and-confirm-shipped) · [Conflict resolution](0040-the-agent-resolves-merge-conflicts-in-review.md)

**Measuring the M23 exit.** Take one Feature from creation through a local merge. Use M20's units for each click, keypress, typed submission or dialog choice. Record all actions, including creation, permissions, memory proposal decisions and recovery. Report the subtotal through the first resolved ticket alongside M20's measured 55 actions through ticket 01 of six. Report the full total through merge separately and identify any actions beyond one per gate plus Clarify answers. [M20 measurement](../research/2026-11-29-v03-interaction-baseline.md)

[ADR 0042](0042-the-gate-shows-what-the-developer-approves.md) specifies the output shown at Spec and Tickets gates and the request shown when an agent waits.
