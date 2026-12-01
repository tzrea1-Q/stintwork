# 12 — The agent speaks the developer's language

Status: resolved
Blocked by: none

## What to build

Sync the setting in `packages/web/src/i18n/language.tsx` with a project-local server preference under `.stintwork/local/`, using `packages/core/src/brief.ts` (`compileBrief`) and `packages/server/src/stints.ts` for the agent instructions and stint lifecycle. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] Settings' en or zh-CN choice is stored as an uncommitted project-local preference under `.stintwork/local/` and synced with the interface. The interface still works when storage or the server preference is unavailable. Without a stored preference, server-started stints default to English; future M23 server starts use the stored preference.
- [x] Every brief, reply, Finish prompt and handoff request instructs the agent to write to the developer in the selected language; code, identifiers, commit messages and repo documents follow project conventions. Record the chosen language with the stint and use it across recovery and restarts, even if the preference subsequently changes.
- [x] Through public start, reply and finish server actions, inspect the prompts actually sent to a fake agent for both languages, default, persistence and restart/recovery. Unit-test preference and prompt logic, including unavailable storage; preserve existing action contracts.
- [x] Add a Playwright spec at 1440 and 390 px in en and zh-CN: changing the language in settings updates the stored preference, survives refresh and is shown with the stint.

## Comments

**Codex, 2026-12-01:** Implemented a project-local language preference and interface sync, recorded the choice in each new brief, reused it for replies, continuation and handoff requests, and displayed the recorded choice with the stint. Legacy briefs default to English. Added preference and prompt unit tests, a fake-agent prompt test, public-action and recovery assertions, and a four-case bilingual Playwright fixture.

Checks: `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,072 tests); focused core, preference and agent tests passed (3 files, 4 tests); `pnpm --config.verify-deps-before-run=false typecheck`, `lint` (14 warnings and 8 infos), and `format:check` passed; `git diff --check` passed. `packages/web/node_modules/.bin/playwright test --list -c packages/web/playwright.config.ts agent-language.spec.ts` collected four cases. The initial unrestricted web run failed on the changed brief heading and a timeout; the heading contract was restored and the subsequent full runs passed.

Not complete: no reference source was adapted. This ticket names no reference source file, and the language preference work does not identify a corresponding upstream prompt or project-preference implementation; the explicit request to port reference logic and markup therefore remains unmet. Public-action coverage of both languages, the default and restart/recovery needs completion and verification. The coordinator must run `packages/server/src/conversation-stint.test.ts` and `packages/server/src/stint-history.test.ts` outside this sandbox, run the new Playwright spec and full browser suite, and verify persistence and recovery against the real server. Browsers and listening server tests were not run here. Status is unchanged.

**Codex, 2026-12-01 — coordinator follow-up:** Updated the brief prompt expectation and classified project language as a project-wide preference, with viewer-failure coverage. The requested core/server command passed 79 tests, including both fixes; four WebSocket tests failed with sandbox `listen EPERM 127.0.0.1` and require an outside-sandbox rerun. The web suite passed 104 files and 1,072 tests; typecheck, lint (14 warnings, 8 infos), and format:check passed. The coordinator's recovery-test change was preserved.

**Codex, 2026-12-01 — language sync follow-up:** Made a valid browser choice authoritative on load and mirrored mismatches to the project; fresh or unavailable storage adopts the server choice, and the browser fixture checks its own POST response. Added load and race tests; the web suite passed 104 files and 1,079 tests, typecheck, lint (14 warnings, 8 infos), and format:check passed, and all four Playwright cases collected. Browser execution remains for the coordinator outside the sandbox.

**Codex, 2026-12-01 — browser isolation follow-up:** Stubbed language preference POSTs in all language-seeding and language-switching specs, isolated the fresh-profile GET in the language spec, and removed any copied fixture preference; all 704 browser cases collected, the full web unit suite passed (104 files, 1,079 tests; one worker, 20-second timeout after an initial load-affected run was interrupted), and typecheck, lint (14 warnings, 8 infos), and format:check passed. Browser execution remains for the coordinator outside the sandbox.

**Coordinator, 2026-12-01:** Outside the sandbox: the full unit suite's seven failures were the brief prompt expectation, the unclassified `POST /api/project/language` route, a continuation-prompt expectation in `stint-history.test.ts` (fixed by the coordinator), and four load timeouts that pass alone (186 + 24 tests). The browser suite first failed 117 tests: the interface adopted the shared server preference over localStorage, so specs flipped each other's language. The sync now runs from the interface to the server; a fresh profile adopts the server value. Specs that change language stub the route, so the shared fixture server never stores a preference. Final browser suite: 700 of 704. The four `motion-*`/`appearance` failures are a long-task flake that fails 2 in 6 runs on the base branch too under concurrent load.
