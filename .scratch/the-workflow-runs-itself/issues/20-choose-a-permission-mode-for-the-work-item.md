# 20 — Choose a permission mode for the work item

Status: ready-for-agent
Blocked by: 13

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the developer approved 15 commands and waited 46 minutes in total. Almost all of them were commands that write a log under `/tmp`, which **Edit freely** treats as outside the worktree (`packages/core/src/permission-levels.ts`). The permission level can be changed only on a running stint, and nothing says what each level allows. The reference shows its modes beside the composer, with an icon and a one-line description each (`apps/web/src/components/chat/runtimeModeConfig.ts` under ADR 0026).

## Acceptance criteria

- [ ] The composer shows the permission level beside the model picker whenever the work item's conversation is open, not only while a stint runs, with an icon and a one-line localized description for each level of Ask, Edit freely and Autonomous. Changing it sets the work item's choice under ticket 13. The creation form offers the same control.
- [ ] Under **Edit freely**, a command whose paths outside the worktree are all inside the operating system's temporary directory is approved like a command inside the worktree. Unit tests cover `/tmp`, `$TMPDIR` on macOS (`/var/folders/...` and `/private/var/folders/...`), redirects, and paths that only look like the temporary directory.
- [ ] Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
