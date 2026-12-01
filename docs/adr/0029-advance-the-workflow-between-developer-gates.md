<!-- SPDX-License-Identifier: Apache-2.0 -->
# Advance the workflow between developer gates

Accepted by the maintainer for M23.

In M20, scheduling stints took 13 developer actions by the end of the first ticket. Approving the Tickets gate should be enough to start work on every eligible ticket. The developer stays involved when an agent needs an answer and when the work reaches a gate. [Conversation decision](0025-the-work-item-conversation-is-the-primary-surface.md) · [M20 action log](../research/2026-11-29-v03-interaction-baseline.md)

**Starting work.** When creating a Feature, the developer chooses **Create and start Clarify**. The action names the agent, opens the conversation and starts the first stint. An existing work item, including one discovered through GitHub, waits for the developer to start its first stint. After that, approving a gate records the approval and starts the next stage with its configured default agent. Gate cards show these decisions, including which agent and ticket are starting. A developer who sends a change request at a gate continues work on that stage.

**Finishing a stint.** A question leaves the stint open so the developer can answer the same agent. When the agent explicitly signals completion with no queued replies or outstanding permission requests, the server collects the handoff and checkpoints once. This extends M22's developer-initiated **Finish stint** to support unattended work between gates. Each stage still needs the developer's gate decision. [Checkpoint decision](0004-checkpoint-commit-when-a-stint-ends.md)

**Implement.** Start one stint for the first unblocked `ready-for-agent` ticket in dependency order, breaking ties by ticket number. After its checkpoint, read the ticket status from the tracker. If the ticket is resolved, select the next eligible ticket. A deferred ticket can stay parked while independent ready tickets run. If the stint ends with its ticket unresolved, pause there and show its handoff and what is blocking progress. The Implement gate still requires all tickets to be resolved.

**Review.** Send all open findings from the review together to one fix stint with the Implement agent. Keep the work item in Review so the developer's Implement approval stands. Run Review and the configured checks against the fix checkpoint. If the new review still has open findings, show them on the Review gate card. The developer decides whether to send another fix stint. This gives the agent one chance to address findings without scheduling by hand and gives the developer control over repeated fixes.

**Ship.** Approving Review shows a Ship card with the reviewed commit and merge destination. For a local merge, **Merge locally** is the developer's single Ship decision. On the GitHub path, publishing the branch and opening the pull request require explicit approval. The existing pull request checks and merge confirmation apply. [Ship flow](../getting-started.md#10-merge-and-confirm-shipped)

**Measuring the M23 exit.** Take one Feature from creation through a local merge. Use M20's units for each click, keypress, typed submission or dialog choice. Record all actions, including creation, permissions, memory proposal decisions and recovery. Report the subtotal through the first resolved ticket alongside M20's measured 55 actions through ticket 01 of six. Report the full total through merge separately and identify any actions beyond one per gate plus Clarify answers. [M20 measurement](../research/2026-11-29-v03-interaction-baseline.md)
