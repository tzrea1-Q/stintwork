# 42 — Choose the agent and model from one picker

Status: resolved
Blocked by: none

## What to build

The developer reported this in the fourth M22 walkthrough on 2026-12-06. The brief preview offers an agent but none of that agent's models. The conversation composer shows four separate controls. They want one model entry point in both places, as in the reference: the trigger shows the agent's icon, the model and the effort, and opens one panel. They also reported that the spinner beside "正在检查 Agent" (Checking agent) does not line up with its text.

Reference: `ProviderModelPicker.tsx`, `ModelPickerContent.tsx`, `ModelPickerSidebar.tsx`, `ModelListRow.tsx`, `ComposerModelEffort.tsx`, `ComposerFooterControls.tsx` and `ComposerControl.tsx` in the T3 Code checkout.

Changes:
1. **One picker component** for the brief preview and the composer. A rail lists favourites and the agents, the middle searches and lists the selected agent's models, the right column lists effort levels, and the footer holds speed (when the agent advertises it) and the permission level. Measurements, spacing, states and keyboard behaviour follow the reference; colours and fonts stay Stintwork's.
2. **Brief preview.** The picker replaces the separate agent and permission selects. Any registered agent can be chosen. The stint starts with the chosen agent, model, effort, speed and permission level, all set before the first prompt.
3. **Composer.** The picker replaces the agent label and the separate selects, and sits right-aligned beside the send button. The agent cannot change within a stint: other agents are disabled in the rail with a tooltip saying why. Changes still apply from the next turn.
4. **Models before a stint exists.** Stintwork remembers the options each agent last advertised, per user, and fills gaps from existing stint logs. An agent that needs no download refreshes its list when the picker shows it. An agent that would need a download shows its default model and an explicit button that prepares it and loads its models. ADR 0011 stands: nothing is downloaded without that click, and a bundled download still shows its size first.
5. **A choice the agent no longer offers** does not fail silently: the stint runs on the agent's default and the conversation says so.
6. **Spinner.** The preparation spinner sits on the same line as its text, vertically centred, at the left.

## Acceptance criteria

- [x] Agent and server tests cover remembering advertised options, backfilling from logs, loading without a download, requiring the click when there would be one, starting with each chosen setting before the first prompt, and a choice no longer offered.
- [x] Unit and browser tests cover the picker in the brief and the composer: search, rail, effort, speed, permission, favourites, keyboard, disabled agents and the load button.
- [x] The preparation status is covered by a layout check that its spinner and text share a centre line.
- [x] Checked at 1440, 1024, 768 and 390px in en and zh-CN, light and dark, beside the reference.

## Comments

2026-12-06 — Codex: Added the shared model picker, per-user advertised-option catalog and bounded agent probing, startup and next-turn settings, recovery of settings, and a conversation notice for unavailable choices. The picker preserves per-agent choices and favourites, supports model-specific effort and speed, and retains explicit download confirmation. Updated preparation alignment and bilingual coverage. Adapted the reference's `ProviderModelPicker.tsx`, `ModelPickerContent.tsx`, `ModelPickerSidebar.tsx`, `ModelListRow.tsx`, `ComposerModelEffort.tsx`, `ComposerFooterControls.tsx`, `ComposerControl.tsx`, provider icons in `Icons.tsx`, and Grok and Antigravity harness marks under ADR 0026.

Checked the affected agent, core, server and web unit tests, `pnpm typecheck`, `pnpm lint` (14 existing warnings), and `pnpm format:check`. Browser specs were updated for all four requested widths and both languages and themes; Playwright and the visual comparison remain for the developer outside the sandbox.

2026-12-07 — Codex: Revised picker browsing, per-model choices, keyboard and presentation; extracted the adapted sidebar, list, list row, effort and footer. Catalog defaults now come from the first session advertisement, refreshes are quiet, and log backfill is deferred. Unavailable settings appear as system notices. Updated unit and browser coverage; the browser checks and visual comparison require the developer's outside-sandbox run.

2026-12-07 — Codex: Corrected the narrow-screen popup and brief wrapping, truncation metadata, effort alignment, neutral states and loading controls; extracted picker preferences and catalog hooks. Recovery now preserves cached defaults and a complete catalog skips log backfill. A closing dropdown releases Escape immediately. Updated the browser specs and added server and overlay regression tests. Playwright remains for the developer's outside-sandbox run.

2026-12-07 — Codex: Guarded composer and drawer key handlers against prevented events and React events from portalled overlays. Restored dropdown exit animation; the browser spec waits for the permission menu to close before dismissing the picker. Updated the narrow-screen badge and interrupt assertions and added composer and drawer regression coverage.

2026-12-07 — Codex: Updated the remaining web unit tests to exercise the model picker and permission menu, kept the brief usable when catalog fetch fails synchronously or returns no response, and replaced picker size literals with spacing units and a viewport-width token. The full web project passed; the core and agent run passed except for adapter-cache tests blocked by native process inspection in the sandbox.

2026-12-07 — Codex: Moved bounded model probing into the preparation sessions, retained per-model results and probe timestamps, stopped age-based refreshes, and cancel and await a same-agent quiet load before starting. Centered the effort header and added handshake, timeout, catalog and cancellation coverage.

2026-12-07 — Claude: Verified outside the sandbox. The five affected browser specs pass (315 tests at 1440, 1024, 768 and 390px in en and zh-CN, light and dark, with layout checks); model-picker and composer-settings pass again on the final code (33). Compared beside the reference by eye: the brief at 1440 (light and dark) and 390, and the composer at 1440. With real agents, the catalog read Codex, Claude and Antigravity, and Grok reported that it needs a login. A real Codex stint started with "6 Luna, Low" applied both before its first prompt. The review also found and fixed one serious bug: Escape in the picker stopped the agent's turn.
