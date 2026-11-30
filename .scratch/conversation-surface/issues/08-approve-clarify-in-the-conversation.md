# 08 — Review unresolved handoff items and approve Clarify inline

Status: ready-for-agent
Blocked by: 07

## What to build

Place the gate below Clarify’s stint so the developer can read its output, settle pending conditions and approve without leaving the conversation. [Spec, story 9 and gate decision](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Show the handoff, gate output, outstanding conditions and the action needed for each. A missing handoff or pending memory proposal blocks approval. Deciding the last proposal inline updates the gate using the existing readiness rules.
- [ ] List the handoff’s Unresolved items above the approval action. If any remain, require the developer to confirm they have read them and that none needs an answer in this stage. Cancelling leaves the gate and Needs you unchanged. When none remain, approval proceeds without this confirmation.
- [ ] Enforce the confirmation through the existing gate write, including other entry points to that action. Persist it with the approval when required. Record who approved, when and at which commit in the work item’s workflow record. Display the approval between stages. Every Needs you item cleared by approval stays readable in the conversation after refresh.
- [ ] Through public project-server actions verify an unconfirmed attempt cannot clear unresolved items, a confirmed approval advances Clarify to Spec, and the history still contains the original questions. Starting Spec is a separate developer action. Exercise the gate with and without unresolved items at 1440, 1024, 768 and 390 px in English and Simplified Chinese.
