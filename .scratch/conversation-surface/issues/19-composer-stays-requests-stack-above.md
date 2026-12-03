# 19 — Keep the composer and stack requests above it

Status: resolved
Blocked by: none

## What to build

The 2026-12-02 same-content comparison (reference replay transcripts played through both apps) showed the composer disappearing whenever a request exists: the reply box moves inside a bordered "Requests" box with a title row and pagination. After every ordinary turn a "Waiting for your reply" request repeats the agent's last message as raw Markdown with "Show in conversation". The reference keeps one composer card at the bottom at all times; a pending question, plan or stage-close card sits directly above it, attached to its top edge, with no extra title row.

Rework `packages/web/src/work-item/Composer.tsx` and `packages/web/src/work-item/requests/` against `apps/web/src/components/chat/ChatComposer.tsx`, `ComposerSurface.tsx`, `ComposerFooterControls.tsx`, `ComposerPrimaryActions.tsx`, `ComposerPendingUserInputPanel.tsx` and `ComposerBannerStack.tsx`:

- The composer is always present while a stint is open: a rounded two-row card (text area, then a footer). The footer shows the stint's agent and permission level as quiet labels on the left and the primary action on the right (Send, Stop, or Submit while a question is pending). Drop the separate "Enter to send" hint line; keep the shortcut in the placeholder or tooltip.
- Remove the reply-waiting request. Waiting for a reply is the composer's resting state; Needs you still lists it.
- A pending question, plan or stage-close card renders directly above the composer, attached to it, with no "Requests" title. When several are pending, show a small "1 of 2" switcher inside the card header only then. Question option keys render as small bordered key caps, as in the reference.
- "Jump to latest" sits centred above the composer, not at the page edge.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] With no request, while working, with a question, plan or stage-close card, and while a permission is pending, the composer card stays at the bottom with Stop available during a turn. No reply-waiting request remains, and the last agent message is never repeated outside the timeline.
- [ ] Stacked cards attach to the composer; the switcher appears only with more than one card; keyboard order runs card then composer; Needs you still opens the right card.
- [ ] Unit-test composer states and stacking; update the request specs.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: question waiting, turn finished (resting composer), stage-close card.

## Comments

- 2026-12-02 · Codex: Continued the existing adaptations of `apps/web/src/components/chat/ChatComposer.tsx`, `ComposerPrimaryActions.tsx`, `ComposerPendingUserInputPanel.tsx`, and `ComposerBannerStack.tsx`; consulted `ComposerSurface.tsx` and `ComposerFooterControls.tsx` at `f98130d9b5518d36d789b0c718ba7e96a55c4397`. The pre-merge same-transcript visual comparison remains for the coordinator.

- 2026-12-02 · Codex: Coordinator replay found the duplicate question input, missing Stop, a stuck close-stage loading state, an oversized waiting-stage card, and insufficient attachment inset. The question now uses the composer for Other and free text; the card can collapse and decline in its header; Stop remains available alongside Submit. The close-stage preview has a bounded wait and retry, and its waiting state starts as an inset compact bar while saved progress opens expanded. Added tests for the reported 200 response, failure and timeout; the cause of the observed stuck request was not reproduced from the response payload alone. Coordinator reported 831/832 browser tests passing, with the remaining motion-board failure passing alone. A new same-transcript comparison is still needed after these changes.

- 2026-12-02 · Codex: Coordinator traced the stuck preview to per-item close-stage GETs from the global progress hook, compounded by refetches on live status changes. Replaced that fan-out with a filesystem-only current-stage progress flag in project snapshots, used by both Needs you and the conversation; only an open close card requests a preview, with a 30-second timeout and Retry. Added regression coverage for 50-item load, live updates, snapshot progress and stale records.

- 2026-12-02 · Codex: Coordinator's 28 browser failures: the 12 failed close-stage variants omitted the current-stage progress flag in their snapshots; the four long-content tests clicked the already-expanded card's approval action and thereby completed it; and all 12 question/plan tests exposed a missing Stop when a question and plan were pending together. Updated fixtures and the long-content assertions, and restored question Stop alongside a plan while retaining the protection for ordinary pending permissions. The coordinator must rerun the browser suite to verify the fixes.

**Coordinator, 2026-12-02 — same-transcript comparison, merged:** I played the reference replay transcripts `question` and `showcase` through the reference app and through Stintwork (agent registry pointed at the reference replay agent), at 1440 en light and 390 zh-CN dark.

Matches the reference:
- The composer card stays at the bottom in every state, with the agent and permission labels on the left.
- While a question is pending, the composer is the question's text input ("Choose an option above"), with Submit and Stop side by side.
- The question card is attached above the composer, with key-cap option keys and Decline beside the collapse control.
- No reply-waiting request remains. After a turn, the stage-close offer is a one-line bar above the composer.

Also found and fixed while verifying: the web fetched the close-stage preview for every work item (about 50) on each load and on each live update, so the open card waited more than 10 s and showed "Loading stage requirements…". The snapshot now carries `hasCloseStageProgress`, and only the open card fetches its preview.

Remaining differences belong to tickets 21 (stint header rows, brief bubble), 23 (code and table rendering) and 24 (header height).

Checks outside the sandbox: browser suite 831/832. The one failure, `motion-board` "board snapshot continuity at 1440px", is the known long-task flake under full-suite load, and passes alone. Server and core units 2,155, with the three load flakes passing alone. Web units 1,202. Typecheck, lint and format pass.
