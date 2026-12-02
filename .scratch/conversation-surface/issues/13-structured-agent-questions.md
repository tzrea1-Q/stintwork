# 13 — Probe and support structured agent questions

Status: resolved
Blocked by: none

## What to build

Extend `spikes/acp-probe/` to test real bundled Codex and Claude form elicitation, including the modes in which each can send it; record versions, setup, observations and limits in `docs/research/`. Codex outside Plan collaboration mode is unverified. Advertise `elicitation.form` in `packages/agents/src/index.ts`; persist and replay question and answer events. Adapt `apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx` (`ComposerPendingUserInputPanel`) and `apps/web/src/pendingUserInput.ts` (`derivePendingUserInputProgress`) to the request area and order questions with permissions. Question-asking stage briefs ask agents for options and a marked recommendation.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] First extend and run the probe against real Codex and Claude in applicable modes; record whether each actually sends form elicitations, including failures and untested modes, in dated research. Do not infer Codex behaviour from adapter source.
- [ ] Render single- and multi-select options, Other with a custom answer, number-key shortcuts and multi-question progress. Submit the exact answers once to the live ACP request; preserve question and answer in stint history and replay. A pending question after restart is expired and cannot be answered unless renewed, like permission recovery. Keep question and permission ordering and selection stable.
- [ ] Unit-test forms, shortcuts, queue ordering, answer serialization and expired/renewed recovery. Public server tests with a fake ACP agent cover capability negotiation, request, response, log replay, restart and duplicate submissions. Verify briefs ask for options and identify a recommendation without preselecting an answer.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments


### Codex — 2026-12-02 (work in progress)

- Added the dated probe research record, including full observed requests and the discrepancy between the coordinator's Codex version note and the executable version in the summaries.
- Added a `questions` workflow-stage flag, enabled it for Feature / Clarify, and added local and GitHub brief guidance with a focused unit check. The flag is not yet wired to agent launch and structured question handling is not implemented; this is not ready for acceptance.
- No reference source was adapted in this stage. The existing probe edits and previously adapted files remain unchanged from the earlier stages.
- `typecheck`, `lint` (14 warnings, 8 informational diagnostics), `format:check`, and Playwright `--list` (724 existing tests) passed. Playwright browser cases were not run or added.
- The requested combined web/server/agents/core unit run required `--configLoader runner` because the default loader attempted a write through the shared `node_modules` symlink and got EPERM. The new brief tests passed. The combined run was interrupted before the server suite completed; it had four adapter-cache failures. A focused rerun reproduced all four: process ownership cleanup could not inspect the adapter in the native process table in this sandbox.
- Still required: ACP elicitation handling, durable question/answer and recovery, stage mode selection and logging, question request/answer UI and API, plan switch card and revision flow, translations, all requested unit/public-server/Playwright coverage, full validation, and coordinator reference comparison.

### Codex — 2026-12-02 (Stage A work in progress)

- Updated the research with installed Codex 0.172.0: default timed out without a question; Plan produced a form and completed. The earlier bundled 0.159.3 observations remain distinct.
- Added a launcher option that selects and records advertised Codex `collaboration_mode=plan`, with fake-agent tests for the advertised/unadvertised cases and Claude. It is deliberately not connected to server launches until the form handler exists. Added an initial schema-to-question mapping and focused test; it is not yet connected to events or validation.
- Focused agent/core tests passed (13 tests). Typecheck, lint (14 warnings, 8 informational diagnostics), and format:check passed. The combined core/agents/server Vitest run was interrupted before the server suite completed; it is not a passing suite. It recorded nine adapter-cache failures; focused reruns reproduced native process-table inspection failures for: installed preparation/handshake/cache reuse (Claude and Codex); fake-ACP handshake fallback; offline warm reuse (Claude and Codex); bundled smoke/cold-warm launch (Claude and Codex); and stint-start handshake with explicit executable (Claude and Codex). The sandbox cannot inspect the adapter process to prove cleanup. Socket-dependent tests were not reached, so no socket-specific outcome is claimed.
- Still required: advertise and handle form elicitation and decline URL mode; server pending callback and stop/cancel resolution; wire the stage flag on launch and resume and test recovery; question/answer events, replay, expiry and renewal; schema validation and duplicate-safe public answer actions; plan implement/revise actions and queued revision; snapshot exposure; the specified core and fake-ACP public server tests; and a completed validation run. No UI changes were made.

- Codex 2026-12-02 (A1): advertised form elicitation, added cancellable question callback and URL decline, verified switch-mode plan passthrough; focused tests 42 passed and agents typecheck passed; full agents suite 465 passed / 9 adapter-cache failures because sandbox process-table inspection is unavailable.

- Codex 2026-12-02 (A2+A3): wired question-stage Codex collaboration and pending form callbacks, added durable question/collaboration events, schema mapping and restart expiry; core suite 1,029 passed, focused server/agent/core checks passed; combined core/agents run had nine sandbox process-table failures, and standard typecheck hit cross-worktree dependency links (current-worktree aliased core/agents/server/web checks passed).

- Codex 2026-12-02 (A4+A5): added validated, receipt-confirmed question answers and plan implement/revise actions with priority reply replay and fake-ACP coverage; focused checks passed, core/agents runnable subset 1,445 passed, alias typechecks/lint/format passed; full server run and socket/process-dependent subset were interrupted after sandbox failures, two GitHub gate marker tests still failed with one worker, and the conversation test timed out at 15s but passed diagnostically at 30s.

- Codex 2026-12-02 (Stage B): added question and plan request cards, composer actions, timeline records, Needs you navigation, translations, unit coverage and the large-timeline Playwright matrix. Adapted `RequestArea.tsx`, `QuestionPanel.tsx`, `pendingUserInput.ts` and `PlanCard.tsx` from the attributed reference files under ADR 0026. Web suite: 110 files / 1,128 tests passed; subsequent focused timeline/panel tests: 48 passed. Workspace typecheck, lint (15 warnings, 8 infos), format:check and Playwright `--list` (736 tests) passed. Browser execution is unverified: sandbox denied the test server's 127.0.0.1:4178 listen with EPERM, so the coordinator must run `NODE_OPTIONS=--conditions=development pnpm --dir packages/web exec playwright test e2e/questions.spec.ts --workers=1` outside the sandbox and inspect its screenshots.

- Codex 2026-12-02 (Stage B visual follow-up): separated option labels from descriptions and verified exact radio names; flattened question and plan layouts, moved question navigation beside progress, compacted plan typography, and replaced the duplicate timeline permission status with request icons. Web suite passed (110 files / 1,130 tests); workspace typecheck, lint (15 warnings, 8 infos), format:check and Playwright discovery (12 question cases) passed. Browser rerun remains blocked here by localhost listen EPERM; the coordinator must rerun the 12 cases and inspect the new screenshots outside the sandbox.

**Coordinator, 2026-12-02 — probe, side-by-side check, merged:** I ran the probe against real agents outside the sandbox; [research](../../../docs/research/2026-12-02-structured-agent-questions.md) has the details.

| Agent | Default mode | Plan collaboration mode |
|---|---|---|
| Codex, bundled 0.159.3 | No form elicitation | Asks with options |
| Codex, installed 0.172.0 | No form elicitation | Asks with options |
| Claude | Asks with options | — |

In Plan mode Codex does not edit files. It asks "Implement this plan?" (`switch_mode`), and accepting that lets the edit happen.

Reference: the pinned checkout's `question` replay scene, a card above the composer with "(Recommended)" options, number keys and Submit. Stintwork: `e2e/questions.spec.ts` with a Codex-style question, a Claude-style question and a plan request, 12/12 outside the sandbox.

Review rounds fixed:
- options whose label and description formed one accessible name
- a question card nested inside the request-area card
- text at 12–13 px
- the leftover yellow "waiting for permission" status line
- record rows without icons
- an oversized plan heading
- large question-navigation pills

Server checks outside the sandbox: `question-answers`, `stint-questions`, `stints`, `github-lifecycle` and `stint-permissions` passed 138/138; one load flake passed when run alone. Workspace typecheck passed after I replaced my symlinked dependencies with a real install.
