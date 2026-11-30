# 09 — Verify the one-stint Clarify exit

Status: ready-for-agent
Blocked by: 04, 05, 06, 08

## What to build

Complete Feature Clarify from its conversation with a developer’s signed-in agent. Record the observed evidence in this ticket’s Comments so the developer can verify the milestone against the stint history and Git. [M22 exit walkthrough](../spec.md#m22-exit-walkthrough)

## Acceptance criteria

- [ ] Open a Feature work item in Clarify, preview the brief and start one stint. Record the work item, branch, starting commit and stint ID. Answer the first question in the composer, then send a follow-up while the agent works. Observe it queued and then received. Verify the agent uses both answers in the same stint without an intervening handoff or checkpoint.
- [ ] Answer a live permission request inline. Expand the surrounding steps to inspect the command and reported project-memory edit. Open Diff before the checkpoint and verify it still identifies the preceding committed revision.
- [ ] Choose Finish once the agent is waiting and the queue is empty. Read the handoff, verify its checkpoint on the work item branch and inspect the updated committed Diff. Decide each memory proposal alongside its stint. Observe what the gate still requires before the final decision.
- [ ] The developer approves Clarify from the conversation, confirming any remaining Unresolved items. Verify the recorded approval, current stage of Spec, and exactly one Clarify stint for this walkthrough. Record the checkpoint and approval commit IDs. End the walkthrough at approval.
- [ ] On the same revision, run the repeatable public-action and browser fixtures from the spec. Record actual results separately from the signed-in walkthrough. Check 1440, 1024, 768 and 390 px in English and Simplified Chinese, with both colour schemes at 1440 and 390 px. Save screenshots and check long-output scrolling, reachable composer and decision controls, and focus return from the narrow sheet. [Repeatable checks](../spec.md#repeatable-checks) · [Frontend guide](../../../docs/agents/frontend.md)
