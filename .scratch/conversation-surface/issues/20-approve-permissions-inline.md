# 20 — Answer permissions on the step that asked

Status: resolved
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

- 2026-12-02 · Codex: Moved ordinary permission actions to their conversation event row, kept plans in the composer stack, and retained existing Needs you answering and recovery bindings. When a permission arrives during handoff without a matching visible tool step, its permission event is shown as a standalone timeline row; it remains actionable during handoff. Needs you and initial load focus the pending row. Replies remain queued until the request is answered; no decline-and-redirect capability is advertised. Adapted reference files: `apps/web/src/components/chat/TimelinePendingApprovalRow.tsx`, `ComposerPendingApprovalActions.tsx`, `ApprovalText.tsx`, `TimelineWorkEntryRow.tsx`, and `MessagesTimeline.tsx` at `f98130d9b5518d36d789b0c718ba7e96a55c4397`. The coordinator's same-transcript browser comparison remains before merge.
- 2026-12-02 · Codex: Following the coordinator's same-transcript review, attached approval controls to the matching tool row, focused the primary option without a container focus box, localized standard ACP option labels while retaining agent names as descriptions, and made More inline. Stop remains available during a running permission, replies stay queued, and the duplicate composer hint was removed. Updated unit and browser coverage; a fresh browser comparison remains for the coordinator.

**Coordinator, 2026-12-02 — same-transcript comparison, merged:** I played the reference `approval` transcript through both apps at 1440 en light and 390 zh-CN dark. The pending permission now sits on the asking command row as "Waiting for approval · Decline · Approve · More", with localized labels and the agent's option names as descriptions. Stop stays available, and the composer placeholder says replies wait. Clicking Approve inline continued the turn to its final message. The answered record still shows as its own row after the turn; ticket 21 folds it into the turn. The global attention banner and the stint header rows belong to tickets 24 and 21.

Checks outside the sandbox: browser suite 824/836 on the first run; all 12 failures were a locator in `requests.spec.ts` that matched both Approve and Always approve. I made the approve locators exact across specs; the affected specs pass 100/100. Web units 1,209, typecheck, lint (14 warnings) and format pass.
