# 21 — Answer requests from beside the composer

Status: resolved
Blocked by: 16, 20

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), approval requests were easy to miss: they appear inline in the conversation stream with small text buttons, often far above the composer. The reference docks the pending request at the composer, with Approve as the primary button, Decline beside it and other options under More (`apps/web/src/components/chat/ComposerPendingApprovalActions.tsx` and `TimelinePendingApprovalRow.tsx` under ADR 0026).

## Acceptance criteria

- [x] While a stint has an open permission request, question or plan approval, the oldest one appears in a panel docked above the composer: what is asked (the command, the files or the plan), the stint and agent, and the actions. Approve is the primary button, Decline is next to it, and options such as always allowing for this stint are under More when the agent offers them. Answered requests stay in the conversation as one compact line with the decision.
- [x] The panel shows how many requests are waiting, and answering one shows the next. Keyboard shortcuts approve and decline the focused request, and focus moves to the panel when a request arrives while the composer is not being typed in.
- [x] Fake ACP public-action tests cover a permission request, a question and a plan approval answered from the panel. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-14 — Claude: resolved in `3206e66`. The answer endpoints did not change; fake ACP public-action coverage for permissions is in `packages/server/src/stint-permissions.test.ts` and for questions and plan approvals in `packages/server/src/stints.test.ts`. Shortcuts are Alt+A and Alt+D, matched on the physical key so macOS Option works, and ignored while typing. Checks run outside the sandbox: web, core and agents unit tests pass (web 1,508); browser `request-dock`, `approvals`, `questions`, `permission-mode`, `settings-carry`, `review-close-stage`, `next-start` and `dialogs` 504 pass; typecheck, lint (14 warnings, 9 infos) and biome clean. Screenshots reviewed in zh-CN and en at 1440, 1024 and 390, light and dark. Left for later: the dock repeats the command in its subtitle and its body, and the "Permission answered." toast briefly covers the composer controls at 1024 px.
