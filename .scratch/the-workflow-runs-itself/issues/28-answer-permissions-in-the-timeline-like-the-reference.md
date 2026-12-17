# 28 — Answer permissions in the timeline like the reference

Status: resolved
Blocked by: 21, 26

## What to build

In the maintainer's second walkthrough (2026-12-17), the permission request panel "looks ugly". It is a tinted card docked above the composer. The header is small grey text: "Codex · Stint: …", then "等待批准 · {command}". The command repeats in monospace below, a large empty gap follows, and then three pill buttons. Meanwhile the timeline row for the same tool shows "Codex / {command} / 等待批准" as three loose unstyled lines.

Ticket 21 assumed the reference docks permission requests at the composer. It does not. The reference (`apps/web/src/components/chat/TimelinePendingApprovalRow.tsx`, which renders `ComposerPendingApprovalActions.tsx` and `ApprovalText.tsx`, under ADR 0026) answers a permission in the timeline row of the tool that asked:

- The row reads `>_ {command}`, with the command in monospace at foreground colour.
- Under it, a single line holds an amber clock icon and "Waiting for approval", then " · Decline  Approve  More". These are small text buttons, Approve emphasised, and More opens the remaining options.
- The composer placeholder becomes "Send a message to decline and redirect the agent".
- The thread list shows an "Approval" badge.

Reference screenshots, rendered from the reference's dev replay of the "approval" and "showcase" scenarios, are outside the repository at the maintainer's local `reference-shots/t3-approval.png` and `t3-showcase.png`.

## Acceptance criteria

- [x] A pending permission is answered in its tool row as in the reference: the command or file line, then the waiting line with Decline, Approve and More. The permission dock above the composer and its duplicated command are removed. Questions, plan approvals and the reply panel from ticket 26 keep their places.
- [x] The composer placeholder while a permission waits reads "发送消息以拒绝并让 {agent} 改做别的" / "Send a message to decline and redirect {agent}". Sending declines the permission and delivers the message, as the reference does, using the existing permission answer and reply endpoints.
- [x] The row scrolls into view when the permission arrives, and focus moves to Approve when the composer is empty and unfocused. Alt+A and Alt+D keep working for the oldest pending permission. Needs you and the work item card keep showing that an approval is waiting.
- [x] Answered permissions keep ticket 21's compact line.
- [x] Unit tests cover the row states (waiting, answering, failed answer, answered). Browser specs render the same scene as `t3-approval.png` (one command waiting, Supervised/Ask mode) at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots, keyboard access and assertLayout. Update the specs that expect the permission dock: `request-dock`, `approvals`, `steps-and-replies`, `stint-recovery`, `requests` and `permission-mode`. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-17 Codex: Added the standalone pending permission row, localized labels and unit tests for waiting, answering, failure and menu actions. The component is not wired into the timeline; composer behavior, keyboard and focus integration, answered rows and browser specs remain for later slices. Web typecheck, targeted unit tests and Biome format passed; lint passed with the existing 14 warnings and 9 infos. No browser specs were changed.

2026-12-17 Codex: Step B1 wires matched waiting tool permissions into the timeline row and shares answer handling with PermissionAnswer. Added action, failure and answered-path tests. Web unit tests passed (1,554 tests), web typecheck and Biome format passed; lint passed with 14 existing warnings and 9 infos. Browser acceptance and remaining ticket slices were not run in this step.

2026-12-17 Codex: B2 completed: non-plan approvals are answered in the timeline, with recovery, delivery, retry, keyboard, focus and Needs you coverage. The full web suite passed (1,553 tests), web typecheck and Biome format and lint passed. Browser acceptance and later ticket slices were not run. Deleted dock-only tests or cases:

- `permission dock is bounded from the drawer through the request scroller` (permission case): the permission dock no longer exists; plan and question cases remain.
- `opening the stage card replaces the permission actions and allows returning to them`: tests navigation between removed dock panels.
- `permission actions stay outside the bounded scrolling body and More is absent for two options`: tests removed dock layout and tooltips.
- `the en dock counts waiting requests and advances after an answer`: tests the removed permission pager.
- `the zh-CN dock counts waiting requests and advances after an answer`: tests the removed permission pager.

2026-12-17 Codex: B3 adds localized decline-and-redirect composer copy and sends the oldest live non-plan rejection before posting a reply. The timeline and composer share the in-flight answer state and lock; decline failures retain the draft, recovered requests retain normal reply behavior, and a failed reply can be retried without a second decline. Web unit tests passed (1,559 tests), web typecheck and Biome format and lint passed (14 existing warnings and 9 infos). Browser acceptance was not run.

2026-12-17 Codex: Step C code regressions: restricted approval focus to new live permissions with no other focus or open overlay, preserving recovery disablement; fixed next-start retry feedback when a new failure code arrives in the same failed state. Added unit coverage for focus guards and retry state. The request-dock keyboard expectation was stale: B2 explicitly requires Alt+A to work in the composer, including with a draft. Updated approvals, conversation, request-dock, requests, steps-and-replies, timeline and stint-recovery browser specs for timeline rows; added permission-row browser cases for the requested viewports, languages, schemes, screenshots, layout, keyboard and redirect order. No browser test cases were deleted. Build, 1,564 web unit tests, web typecheck, Biome format and lint passed (14 existing warnings and 9 infos). Playwright was not run; browser cases and screenshots require coordinator execution.
- 2026-12-17 — Claude: Verified outside the sandbox. Fixed the row's command span to carry `data-truncate` (assertLayout flagged long commands as clipped without a marker). Results: the 25 browser specs that mention permissions pass except `create-with-model` and `dialogs` focus cases, which fail identically on the base commit `c26acd6` without this ticket (19 failures there) and are tracked separately; `approvals`, `requests`, `request-dock` and the new `permission-row` spec pass 238/238 after the fix. Web unit tests pass (1,564). Screenshots of `permission-row` at 1440 en light and 390 zh-CN dark match the reference scene: monospace command, then the amber waiting line with Decline, emphasised Approve and More, and the decline-and-redirect placeholder.
