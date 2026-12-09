# 39 — Change the permission level from the composer

Status: resolved
Blocked by: none

## What to build

The developer reported this in the third M22 walkthrough on 2026-12-04. The composer footer shows "Codex  自由编辑" (Codex, Edit freely) in the same style the reference uses for its pickers, but nothing can be changed there. The reference composer lets the developer change the runtime mode for the next turn and the model with its effort, right in the footer. See `ComposerFooterControls.tsx`, `ComposerPermissionsSection` and `ComposerModelEffort.tsx` in the T3 Code checkout.

Changes:
1. **Permission level picker.** The permission level in the composer footer becomes a picker with the three Stintwork levels: ask, edit freely and autonomous. A change applies from the next turn of the current stint. It updates the server's permission policy for that stint. Where the agent advertises a matching session mode or config option over ACP (Codex advertises read-only, workspace-write and agent), the agent is switched too. The change is recorded in the stint log, so a restart restores it.
2. **Model and effort.** When the agent advertises model or reasoning-effort config options over ACP, show them as pickers the same way, applying from the next turn. When it does not, show nothing.
3. **Agent name.** The agent cannot change within a stint. Show its name as plain text, not styled as a control, with a tooltip saying the agent is chosen per stage.
4. Changing a setting while a turn is running is allowed. The footer says the new setting applies from the next turn.

## Acceptance criteria

- [x] Server tests cover changing the level mid-stint: the policy applies from the next permission request, the change is logged, and it survives recovery.
- [x] Agent tests cover forwarding the change to an agent that advertises the option, and making no call to one that does not.
- [x] Unit and browser tests cover the pickers, the "next turn" note and the plain agent label, in en and zh-CN, light and dark.

## Comments

### 2026-12-04 — Codex

Added a per-stint settings endpoint, durable requested/applied events and recovery, next-turn ACP and permission-policy updates, and localized composer pickers with an agent tooltip. The installed Codex ACP advertises `read-only`, `workspace-write`, `agent`, and `agent-full-access`; Ask maps to `read-only`, while Edit freely and Autonomous both map to `workspace-write`, with Stintwork applying its own permission policy. It supports both session mode and config-option setters; model and reasoning effort use the advertised options. Added agent, server, recovery and bilingual composer tests, plus a bilingual light/dark browser spec. The browser spec requires an outside-sandbox run.

Checked the affected core, agent, server and composer unit tests, including replay of applied and pending settings, plus `pnpm typecheck`, `pnpm lint` (14 existing warnings) and `pnpm format:check`. Playwright was not run in the sandbox; run `packages/web/e2e/composer-settings.spec.ts` outside it.

### 2026-12-04 — Codex

Adapted `apps/web/src/components/chat/ComposerControl.tsx` for borderless composer selectors and kept the primary action on the footer row at narrow widths. Added compact next-turn status and coverage for control icons, truncation and footer alignment; browser verification remains outside the sandbox.
