# 27 — Choose how many tickets an Implement approval covers

Status: resolved
Blocked by: 05, 06, 26

## What to build

In the maintainer's second walkthrough (`conversation-timeline`, 10 tickets, 2026-12-17), the Tickets gate's button read "批准并开始工单 01 · Codex". The maintainer concluded that only ticket 01 was approved. In fact the sequence from ticket 05 runs every eligible ticket in dependency order without further approval. The maintainer also wants to approve a smaller scope deliberately: one round of tickets whose dependencies are met, or one ticket. Running tickets in parallel is a separate M24 work item; this ticket keeps them sequential.

A round is the set of `ready-for-agent` tickets whose blockers are all resolved at the moment the round starts. For `conversation-timeline` the first round is 01, 02, 03, 04 and 07.

## Acceptance criteria

- [x] The approval that starts Implement offers three scopes:
  - **All tickets** is the primary action, labelled with the count, for example "批准并依次实现 10 张工单 · Codex" / "Approve and implement 10 tickets in order · Codex".
  - **This round only** lists the round's ticket numbers.
  - **One ticket** names the ticket.

  Each scope shows its execution order in an expandable list, numbers and titles in dependency order.
- [x] The chosen scope is recorded with the start intent. The sequence pauses with a clear reason when the scope is exhausted: "第 1 轮已完成" / "Round 1 done", or "工单 01 已完成" / "Ticket 01 done". The paused sequence banner (ticket 06) then offers the same three scopes for the remaining tickets. "All tickets" behaves as today.
- [x] A restart while a scoped sequence runs resumes with the same scope (ticket 09's recovery).
- [x] Unit and fake ACP public-action tests cover each scope, including a round whose tickets unblock later tickets mid-round (those wait for the next round), the pause reasons, and recovery. Browser specs cover the three-scope approval and the paused banner at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-17 — Codex: Incomplete. Added a scope type and preliminary scoped ticket selection with a focused unit check. Scope is not yet wired to approval, persisted validation, sequence continuation, recovery or the UI; no acceptance criterion is complete. The core selection test and build pass; lint reports the baseline 14 warnings and 9 infos. Biome format check fails on the existing formatting of `packages/web/src/work-item/requests/ReplyPanel.tsx`. Server and browser tests were not run.
- 2026-12-17 — Codex: Continued slice 1: validated persisted scope shape, carried scope to the next automatic intent, and derived typed scope-completion status. Approval and Resume still do not accept or freeze a scope; fake ACP and recovery coverage remain outstanding. Core selection and status tests pass (8 tests); build and Biome format pass, and Biome lint reports 14 warnings and 9 infos. No server tests run.
- 2026-12-17 — Codex: Approval and Continue now accept scope choices and freeze the ready round or validate the selected ticket. In-process fake ACP public-route tests pass for round and ticket pauses and Continue with all (2 tests); the round test checks that ticket 02 waits after ticket 01 unblocks it. Build and Biome pass (lint baseline 14 warnings, 9 infos). Restart coverage remains outstanding.
- 2026-12-17 — Codex: Added a pure ticket order and round helper with a unit test, and localized round-done and ticket-done banner messages with catalog samples. The package build, Biome format, lint and 69 focused web/core tests pass. Scoped restart test, scope controls and browser spec remain unwritten; server and Playwright tests were not run.
- 2026-12-17 — Codex: Added Implement approval scope radios, localized action labels, execution-order disclosure and scope request bodies. Focused web and catalog tests pass (137 tests), as do build, web typecheck, Biome format and lint. No server or browser tests run in this slice.
- 2026-12-17 — Codex: Shared the scope controls between approval and the paused banner, added localized Continue labels and scoped resume bodies, and simplified pause-message selection. Banner, approval and catalog tests pass (150 tests); build, web typecheck, Biome format and lint pass. Server and browser tests were not run.
- 2026-12-17 — Codex: Added a scoped round restart test and an approval-scope browser spec; both are unrun and require coordinator validation. The spec covers approval and pause choices, request bodies, responsive layouts, screenshots and an approval keyboard path; full keyboard coverage for every choice and paused banner remains outstanding. Web typecheck, Biome format and lint pass.
- 2026-12-17 — Codex: Synchronized the recovery test with the started second intent and checked the first stint is running at restart; adjusted the browser fixture to publish a finished Implement stint and updated selectors. Restyled shared scope choices with ToggleGroup and a scrollable disclosure. Build, web typecheck, 93 focused web tests, Biome format and lint pass. The recovery and browser specs remain unrun here and require coordinator rerun.
- 2026-12-17 — Claude: Verified outside the sandbox and fixed four defects: close-stage rejected the default scope with 400 when every ticket was blocked; the web snapshot validator rejected `round-done` and `ticket-done`, so a finished round would have made the whole snapshot invalid; the paused banner labelled Continue "Continue 0 tickets in order" when no ticket was ready (now "Resume" again); and the selected scope was indistinguishable on the warning card. Also fixed the spec's keyboard step (Radix moves roving focus in a timeout) and the execution-order rows' accessible text. Results: `approval-scope.spec.ts` 12/12; related browser specs (ticket-sequence, sequence-pause, close-stage, request-dock, conversation-gate, start-card, reply-dock, review-gate-blockers, recovery, approvals) 410 passed; web unit 1,548 and core 1,075 passed; sequence, next-start and close-stage server tests 84 passed, including the scoped restart test. Keyboard access is exercised on the approval card; the paused banner uses the same component.
