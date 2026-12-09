# 07 — Decide memory proposals at the stint that produced them

Status: resolved
Blocked by: 01

## What to build

After a checkpoint, let the developer inspect each proposed change to project memory and use the existing Accept and Reject actions from the originating stint. [Spec, story 9](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] Show each checkpoint-derived proposal beside its own stint with the file path and diff. Use a fixture with two stints to verify that a proposal stays with the stint that produced it.
- [x] Before rejection, show the existing warning that rejecting restores the whole file to the stint’s base. Accept one proposal and reject another inline. Verify the accepted change is kept and the rejected file is restored through the existing decision action.
- [x] Verify each successful decision updates the matching Needs you item and Clarify’s memory-proposal condition. Keep the condition pending until the last decision succeeds. A failed decision remains actionable and displays its error.
- [x] Exercise both decisions in the browser fixture and check that each outcome survives refresh. At 1440, 1024, 768 and 390 px in English and Simplified Chinese, the path, warning, diff and both actions remain reachable.

## Comments

**Codex, 2026-11-30:** Rendered each open checkpoint-derived memory proposal after its originating stint's handoff, reusing the existing decision card, warning and API. Errors are shown beside the affected proposal and leave its actions available. Long paths wrap; the inline card omits the redundant English model details in favor of the localized warning. Added two-stint and failure unit coverage, extended the fake-agent server test to check Needs you and Clarify's memory condition between decisions, and added eight bilingual, four-width browser cases for both decisions and refresh. Upstream files adapted: none.

Checks: `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,060 tests); focused Conversation and MemoryProposal tests passed (11 tests). The first unrestricted full run failed 15 tests under concurrent load and before restoring the shared component's details; the final run passed after that correction. `pnpm --config.verify-deps-before-run=false typecheck`, `lint` (14 existing warnings, 8 infos), `format:check`, and `git diff --check` passed. After `pnpm --config.verify-deps-before-run=false --filter @stintwork/core build`, Playwright `--list` collected 8 cases; an earlier collection attempt lacked the core build. Browser execution and the touched server test were not run because this sandbox cannot launch browsers or bind ports. The coordinator must run `node_modules/.bin/vitest run --configLoader runner packages/server/src/memory-proposals.test.ts`, run `packages/web/node_modules/.bin/playwright test packages/web/e2e/conversation-memory.spec.ts`, and visually audit the path, diff, warning and actions at 1440/1024/768/390 in en and zh-CN, including refresh and focus behavior.

**Codex, 2026-11-30 — visual polish:** Added a localized muted memory-proposal label above the path and applied the existing added/removed diff colors to hunk lines while preserving the original text and horizontal scrolling. Unit tests cover both languages, diff headers and content; the browser fixture now checks colors and long-line scrolling at all four widths. Upstream files adapted: none. `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,061 tests); focused tests passed (16). `pnpm --config.verify-deps-before-run=false typecheck`, `lint` (14 existing warnings, 8 infos), `format:check`, and `git diff --check` passed. An initial lint run found an array-index key, corrected before the final checks. Playwright collected 8 cases; execution and visual audit remain for the coordinator because this sandbox cannot launch browsers or bind ports.

**Coordinator, 2026-11-30:** Outside the sandbox (worktree-local install): core, server and web unit tests 2,136/2,137 (one Stop-timing test failed under load and passes 10/10 alone); browser specs 140/140, then `conversation-memory` 8/8 after making the label locator exact. Visual audit at 1440/768, en and zh-CN: each proposal sits with its stint after the handoff, labelled "Memory proposal", with the rejection warning, a coloured diff that scrolls inside the card, and both actions.
