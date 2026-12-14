# 20 — Choose a permission mode for the work item

Status: resolved
Blocked by: 13

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the developer approved 15 commands and waited 46 minutes in total. Almost all of them were commands that write a log under `/tmp`, which **Edit freely** treats as outside the worktree (`packages/core/src/permission-levels.ts`). The permission level can be changed only on a running stint, and nothing says what each level allows. The reference shows its modes beside the composer, with an icon and a one-line description each (`apps/web/src/components/chat/runtimeModeConfig.ts` under ADR 0026).

## Acceptance criteria

- [x] The composer shows the permission level beside the model picker whenever the work item's conversation is open, not only while a stint runs, with an icon and a one-line localized description for each level of Ask, Edit freely and Autonomous. Changing it sets the work item's choice under ticket 13. The creation form offers the same control.
- [x] Under **Edit freely**, a command whose paths outside the worktree are all inside the operating system's temporary directory is approved like a command inside the worktree. Unit tests cover `/tmp`, `$TMPDIR` on macOS (`/var/folders/...` and `/private/var/folders/...`), redirects, and paths that only look like the temporary directory.
- [x] Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- Permission icons adapted from `apps/web/src/components/chat/runtimeModeConfig.ts` at `f98130d9b5518d36d789b0c718ba7e96a55c4397` under ADR 0026.
- 2026-12-14 — Claude: resolved in `30034ea`. The model picker's footer no longer carries the permission entry; the composer, the create form and the start preview show the permission menu beside the model picker. With no stint, the composer shows a hint that replies open once a stint starts. Checks run outside the sandbox: web, core and agents unit tests 3,095 pass; `next-start-flow`, `stint-settings`, `create-work-item` and `stint-permissions` pass except the WebSocket and slow-start cases that fail the same way on `edcfbd0`; browser `permission-mode`, `create-with-model`, `model-picker`, `dialogs`, `settings-carry`, `create-and-start` and `next-start` 294 pass; typecheck, lint (14 warnings, 9 infos) and biome clean. Screenshots reviewed in zh-CN and en at 1440 and 390, light and dark.
