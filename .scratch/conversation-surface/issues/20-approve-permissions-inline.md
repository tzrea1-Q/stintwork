# 20 — Answer permissions on the step that asked

Status: ready-for-agent
Blocked by: 19

## What to build

In the comparison the reference shows a pending permission on the tool row that asked for it: "Waiting for approval · Decline · Approve · More", with the composer placeholder changing to "Send a message to decline and redirect the agent". Stintwork shows a large card at the bottom that exposes "Full permission JSON" by default and repeats labels ("Allow once / Allow once", "Deny / Reject").

Adapt `apps/web/src/components/chat/TimelinePendingApprovalRow.tsx`, `ComposerPendingApprovalActions.tsx` (inline presentation) and `ApprovalText.tsx`. Show the pending permission on its step row with the agent's options; put secondary options and the request details behind More. Show an option's kind only when it differs from its name. While a permission is pending, the composer stays (ticket 19) and its placeholder explains that a message declines and redirects only if the agent supports that; otherwise it says to answer the request above. The timeline scrolls the pending row into view, Needs you opens it, and the answered row becomes a read-only record. Preserve live permission bindings, handoff permissions and recovery rules.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] A pending permission appears on its step row with its options; details are behind More; no duplicated labels; after answering, the row shows the decision.
- [ ] Opening from Needs you or reloading scrolls to and focuses the pending row; recovered requests are actionable only when renewed.
- [ ] Unit-test option rendering, More, keyboard access and the answered record.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: approval pending, approval answered.

## Comments
