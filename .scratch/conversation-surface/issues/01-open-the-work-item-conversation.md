# 01 — Open a work item as its conversation

Status: resolved
Blocked by: none

## What to build

From Pipeline, Overview or Jump to, open the same conversation in the main surface of the desktop or browser app. Use the existing stint history, brief preview and start action. [Spec, stories 1, 2 and 8](../spec.md#user-stories)

## Acceptance criteria

- [x] Open a work item with stints in Clarify, Spec and twice in Implement. Read all segments oldest first, including both Implement stints. Each divider identifies the stage, agent and ticket when present. Each ended segment closes with its handoff and checkpoint or identifies missing evidence.
- [x] Open a new Feature work item in Clarify. Preview its brief, use the stage’s default agent or choose an override, then start from the conversation. Reopen it while the agent is working and see the same stint continue exactly once.
- [x] Use each entry point in the browser fixture. Verify that the developer can still reach review, checks and existing work item actions. Follow Variant D and the project’s source-attribution rules for any adapted files. [ADR 0025](../../../docs/adr/0025-the-work-item-conversation-is-the-primary-surface.md) · [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md)
- [x] Check the empty, active and historical conversation at 1440, 1024, 768 and 390 px in English and Simplified Chinese. Apply the [frontend guide](../../../docs/agents/frontend.md) to the shared UI.

## Comments

**Codex, 2026-11-30:** Built the main conversation with chronological, deduplicated segments, replay and live output, handoff/checkpoint evidence, and the existing brief/start and work-item actions. Kept the drawer container and tabs for other callers and existing details actions. Upstream files adapted: none. Fixed the missing permission banner and stale GitHub explanation, initial-URL focus, conversation/details focus transfer, and shortcuts acting on the hidden Pipeline. Updated unit and browser specs for the conversation while preserving navigation, content, redaction and focus assertions. Deleted `detail width persists and full screen collapses before closing` and `blocked detail storage falls back to the default width`: the main conversation has no docked resize or full-screen toggle. Rewrote the drawer-exit timing assertion for immediate removal and the docked shortcut assertion for the hidden Pipeline. Final `node_modules/.bin/vitest run --configLoader runner packages/web`: **Test Files 103 passed (103); Tests 1044 passed (1044)**. Typecheck, lint and format:check passed with `--config.verify-deps-before-run=false`; lint reported 15 warnings and 8 infos. Playwright collected 450 cases in the six changed spec files but was not executed: this sandbox cannot bind ports or launch browsers. The coordinator must run the browser suite and the specified width, language and colour-scheme visual audit. See the [report](../ticket-01-report.md) for files, commands and results.

**Codex, 2026-11-30 — browser and visual follow-up:** Adjusted brief-dialog animation clearance; fixed the historical Overview fixture to use Recent stints; added a full running-stint/live-event reopening fixture and a test showing ordinary snapshot rerenders do not refetch historical logs. No per-render socket reconnect was found; the isolated ECONNRESET's cause is unconfirmed. Compacted the conversation header, moved stint status and start time into segment dividers, restyled handoff evidence, centred the empty/start state, aligned footer actions, and made historical recovery a muted disclosure. Final web unit suite: 103 files and 1045 tests passed. Typecheck, lint and format:check passed. Playwright collected 192 cases in the three relevant files; execution and the real-browser audit remain for the coordinator. See the [report](../ticket-01-report.md) for commands and item-by-item detail.

**Coordinator, 2026-11-30:** Outside the sandbox: web unit suite 1,045/1,045; changed and new browser specs (`conversation`, `board`, `overview`, `dialogs`, `agent-preparation`, `feature-styling`) 459/459 after one fix round (the first run had 14 failures: brief-dialog gutter, Overview entry, one ECONNRESET not reproduced). Visual audit by the coordinator at 1440/1024/768/390, en and zh-CN, light and dark: the six findings (tall header, duplicated stint state, inconsistent checkpoint type, lost empty state, footer outside the column, loud historical recovery card) were fixed and re-checked. Removed an unused `AnimatePresence` import. Typecheck, lint (no new warnings) and format pass.
