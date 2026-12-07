# 42 — Choose the agent and model from one picker

Status: ready-for-agent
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

- [ ] Agent and server tests cover remembering advertised options, backfilling from logs, loading without a download, requiring the click when there would be one, starting with each chosen setting before the first prompt, and a choice no longer offered.
- [ ] Unit and browser tests cover the picker in the brief and the composer: search, rail, effort, speed, permission, favourites, keyboard, disabled agents and the load button.
- [ ] The preparation status is covered by a layout check that its spinner and text share a centre line.
- [ ] Checked at 1440, 1024, 768 and 390px in en and zh-CN, light and dark, beside the reference.

## Comments
