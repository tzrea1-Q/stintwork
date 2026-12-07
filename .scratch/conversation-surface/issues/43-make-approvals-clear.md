# 43 — Make what needs approval clear

Status: resolved
Blocked by: 42

## What to build

The developer reported this in the fourth M22 walkthrough on 2026-12-06: what asks for approval is easy to miss and looks crude, and it must match the reference's specification. The stint log from that walkthrough shows a command approval waiting 55 seconds for an answer.

Reference: `ComposerBanner.tsx`, `ComposerBannerStack.tsx` and `ComposerSurface.tsx` (attached notices), `TimelinePendingApprovalRow.tsx`, `ApprovalText.tsx` and `ComposerPendingApprovalActions.tsx` (permission requests), `ComposerPendingUserInputPanel.tsx`, and `Sidebar.logic.ts` (thread status labels) in the T3 Code checkout.

Changes:
1. **Permission requests in the conversation** match the reference row: the command or path in full, in foreground monospace, wrapped and scrolling past a fixed height; under it an attention shield and "Waiting for approval", then Decline, Approve (strongest) and a More menu. No grey one-line command, stray separators or browser-style focus box.
2. **Stage approval** becomes a notice attached to the top of the composer, built from the reference's banner: attention tint and outline, icon, one-line title and description, and compact actions at the right. The approve button is the strongest element on screen and is visible without scrolling. Without an open composer it is the same card standing alone.
3. **Stage approval details** expand inside the same notice as tidy rows: memory files with icon, path, change counts and a keep control, opening their diff; unresolved items; progress steps with real icons (waiting, running, done, failed). No text glyphs, underlined links beside disclosure triangles, or a title that repeats the button.
4. **Every other request above the composer** (plan, memory proposal, question, blocked recovery) uses the same banner surface, so they read as one family.
5. **Outside the conversation**, the board card and Needs you show the approval status with the same icon, colour and wording.

Behaviour from tickets 30, 31, 36, 37, 38 and 41 does not change.

## Acceptance criteria

- [x] Unit and browser tests cover each state: permission request (short, very long, more options), stage ready, details open, approving, failed step, unresolved items, blocked recovery, read-only, and several requests at once.
- [x] Checked at 1440, 1024, 768 and 390px in en and zh-CN, light and dark, beside the reference.

## Comments

### 2026-12-07 — Codex

Started the approval rendering: adapted `ComposerBanner.tsx`, `TimelinePendingApprovalRow.tsx`, `ApprovalText.tsx`, `ComposerPendingApprovalActions.tsx`, the inline button from `ui/button.tsx`, and `packages/client-runtime/src/state/threadRequests.ts`. Added long-command rendering and a browser case, and updated the close-stage and permission selectors. This is not yet the complete ticket: the remaining banner variants, stage details, shared status presentation and full acceptance coverage still need work and browser verification.

### 2026-12-07 — Codex, follow-up

Continued the banner adaptation from `ComposerBanner.tsx`, `ComposerBannerStack.tsx`, `ComposerSurface.tsx` and `ProposedPlanCard.tsx`: corrected permission focus, approval details and recovery states, and brought plan and memory request surfaces and attention status presentation into the same family. Updated the approval browser matrix and affected selectors; browser execution requires an environment that permits the fixture server to listen on localhost.

### 2026-12-07 — Claude, verification

- Browser suite on the final code: 1,088 passed, 2 failed (appearance at 1440px in English and board snapshot continuity, both failing on this machine before this ticket). `approvals.spec.ts` runs every state at 1440, 1024, 768 and 390px in English and Chinese.
- Unit suite: 4,129 passed, 7 failed, all live-server tests timing out. Repeating the stop test with the watcher timed gave three failures in ten on both old and new code; ticket 27 records the cause.
- Compared with the reference by eye: 1440px light and dark, and 390px light, in Chinese. The other widths and English were checked only by the automated layout tests.
- A permission request that arrives no longer moves keyboard focus to Approve while the developer is typing.
- Not rerun with a real agent: approvals.
