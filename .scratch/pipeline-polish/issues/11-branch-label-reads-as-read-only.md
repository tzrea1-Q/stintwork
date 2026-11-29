<!-- SPDX-License-Identifier: Apache-2.0 -->
# 11 — Top bar branch reads as read-only

Status: resolved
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

- [x] jsdom tests in `TopBar.test.tsx` cover:
  - the branch renders with the icon and the read-only description, in `en` and `zh-CN`;
  - the chip is not focusable and has no interactive role;
  - with no branch, there is no icon and no description.
- [x] A browser check at 1440, 768 and 390px in `en` and `zh-CN` finds that the top bar doesn't overflow and the project name still shows. The existing layout checks cover this if they include the top bar.
- [x] The existing browser suite still passes.

## Comments

**Coordinator, 2026-11-28:** Implemented by Codex in two rounds.

- The branch now has a `GitBranch` icon and the read-only description, both in its `title` and as `sr-only` text.
- The chip stays a plain, unfocusable `div` with the default cursor.
- Round 1 left `title={snapshot.branch}` on the branch span, which overrode the description on hover. Round 2 fixed it and updated `e2e/top-bar.spec.ts`.
- `e2e/layout-check.ts` now accepts a truncation title that contains the full text, instead of requiring an exact match.

Verification on 5598ab6:

- Built app on this repository at 1440, 768 and 390px, in `en` and `zh-CN`:
  - no top bar or page overflow;
  - the chip and the branch carry the description;
  - `tabIndex` −1, no role, default cursor.
  
  Screenshots were reviewed. At 390px the branch truncates to its first characters after the icon, as it did before.
- `pnpm build`, `pnpm typecheck` and `pnpm format:check` pass. `pnpm lint` shows the same 13 warnings and 8 infos as before.
- `pnpm --dir packages/web test`: 1044 of 1044 passed.
- Full browser suite (4 workers): 562 of 568 passed. Six tests failed under parallel load: `agent-preparation` dismissal cases, `motion-board` 1440 and `motion-moments` 1440/390. They passed alone with `--workers=1`, together with `top-bar` and `layout-check` (138 of 138).

