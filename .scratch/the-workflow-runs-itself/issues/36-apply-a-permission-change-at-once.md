# 36 — Apply a permission change at once, and drop the next-turn note

Status: done
Blocked by: none

## What to build

In the maintainer's walkthrough (2026-12-17), changing the permission level while the agent worked showed "本轮结束后生效" ("Applies after this turn") beside the composer's controls. The maintainer found it strange: the reference and other mature agents show no such note.

How it works today: a change to the permission level, model, reasoning effort or speed made during a turn is queued (`queuedSettings` in `packages/agents/src/index.ts`, filled by `queueSetting`) and applied before the next prompt, via ACP `session/set_config_option` or `session/set_mode`. The composer then shows "Applies after this turn." (`settingsAfterTurn` in `Composer.tsx`) and the model picker a dot titled "Applies from the next turn." (`settingsNextTurn` in `ModelPicker.tsx`).

The reference applies a changed model, interaction mode or runtime mode at the start of the next turn too (`configureSession` per turn in `packages/provider-acp/src/server/adapter.ts`), but shows no note: the composer's controls are simply the settings for the next message. That reading is natural and needs no explanation.

There is one real defect. The permission level also drives Stintwork's own answers to permission requests: with "edit freely", requests inside the worktree are allowed automatically (`policy.autoAnswer` in `packages/agents/src/index.ts`). That local policy is also only updated before the next prompt. So switching from "ask" to "edit freely" during a turn still stops the rest of that turn at every permission request, the opposite of what the person just asked for.

## Acceptance criteria

- [x] The composer no longer shows "Applies after this turn." and the model picker no longer shows the next-turn dot. The controls show the values the next message will use. Remove the unused strings.
- [x] A permission level change takes effect at once for Stintwork's own answers. Later permission requests in the same turn follow the new level, and a pending request that the new level would answer automatically is answered automatically, recorded as automatic, as such answers are today. Lowering the level (for example to "ask") makes later requests in the turn wait for the person.
- [x] The agent-side mode change for a permission level, and model, reasoning effort and speed changes, still apply before the next prompt, as today.
- [x] (Not needed: no decision record covers it.) If a decision record says settings apply from the next turn, a new ADR supersedes the part about Stintwork's own permission answers.
- [x] Tests: agents-package tests for a mid-turn level change (later request auto-allowed; pending request answered; lowering the level), web unit tests for the removed notes, and the affected browser specs updated.

## Comments

2026-12-17 Codex: Updated the local permission policy immediately and re-evaluate live pending requests through the existing automatic answer and delivery events; agent settings remain queued for the next prompt. Removed the next-turn note and marker, updated unit and browser assertions, and added mid-turn permission tests. No ADR covered next-turn application of Stintwork's permission answers. Checks: permission-level and conversation agents tests, full web suite, server conversation and focused settings checks, typecheck and lint passed; broader server runs were interrupted after stalling; lint reported 14 warnings and 9 infos. The restoration transport test also fails against unchanged HEAD in this environment. Browser specs were updated but not run.
- 2026-12-17 — Claude: reviewed the agents change: a pending request is rechecked with the same path checks as a fresh one when the level changes, and only an allow-once option is chosen automatically. Agents permission and conversation tests 31 of 31, server settings tests pass, and composer-settings, permission-mode and settings-carry browser specs pass.
