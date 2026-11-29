<!-- SPDX-License-Identifier: Apache-2.0 -->
# 11 — Top bar branch reads as read-only

Status: ready-for-agent
Blocked by: none

## What to build

On 2026-11-28 the maintainer asked why the top bar shows the current branch but cannot switch it.

The branch is the project checkout's `HEAD` (`git rev-parse --abbrev-ref HEAD` in `packages/server/src/index.ts`). It is read-only by design: stints run in each work item's own worktree (ADR 0009), and Stintwork never switches or writes the developer's checkout. The UI says none of this, though. Project and branch sit in a rounded, bordered chip like the navigation pills, and hovering shows only "name · branch", so it looks like a picker that does nothing.

- In `TopBar.tsx`, the branch is shown with a `GitBranch` icon (`size-icon-sm`, `aria-hidden`) before the name. The name stays monospace and truncates as today.
- The chip doesn't look or behave like a control:
  - no hover or active state;
  - default cursor;
  - not focusable;
  - no `button` or `combobox` role.
  
  Keep the Variant D layout, colours and widths.
- The chip's `title` and its accessible text say what the branch is and that it is read-only:
  - en: "Checked-out branch: {branch}. Read-only; switch branches with git."
  - zh-CN: "当前检出的分支：{branch}。只读，请用 git 切换分支。"
  
  Add the strings to both catalogs. Screen readers still hear the project name.
- When the branch can't be read (`snapshot.branch` is absent), nothing changes from today.

Scope: `TopBar.tsx`, both catalogs, and tests. Follow `docs/agents/frontend.md`, which says to use Tooltip only for labels. Do not make the chip focusable just to show a tooltip.

## Acceptance criteria

- [ ] jsdom tests in `TopBar.test.tsx` cover:
  - the branch renders with the icon and the read-only description, in `en` and `zh-CN`;
  - the chip is not focusable and has no interactive role;
  - with no branch, there is no icon and no description.
- [ ] A browser check at 1440, 768 and 390px in `en` and `zh-CN` finds that the top bar doesn't overflow and the project name still shows. The existing layout checks cover this if they include the top bar.
- [ ] The existing browser suite still passes.

## Comments
