# 39 — Change the permission level from the composer

Status: open
Blocked by: none

## What to build

The developer reported this in the third M22 walkthrough on 2026-12-04. The composer footer shows "Codex  自由编辑" (Codex, Edit freely) in the same style the reference uses for its pickers, but nothing can be changed there. The reference composer lets the developer change the runtime mode for the next turn and the model with its effort, right in the footer. See `ComposerFooterControls.tsx`, `ComposerPermissionsSection` and `ComposerModelEffort.tsx` in the T3 Code checkout.

Changes:
1. **Permission level picker.** The permission level in the composer footer becomes a picker with the three Stintwork levels: ask, edit freely and autonomous. A change applies from the next turn of the current stint. It updates the server's permission policy for that stint. Where the agent advertises a matching session mode or config option over ACP (Codex advertises read-only, workspace-write and agent), the agent is switched too. The change is recorded in the stint log, so a restart restores it.
2. **Model and effort.** When the agent advertises model or reasoning-effort config options over ACP, show them as pickers the same way, applying from the next turn. When it does not, show nothing.
3. **Agent name.** The agent cannot change within a stint. Show its name as plain text, not styled as a control, with a tooltip saying the agent is chosen per stage.
4. Changing a setting while a turn is running is allowed. The footer says the new setting applies from the next turn.

## Acceptance criteria

- [ ] Server tests cover changing the level mid-stint: the policy applies from the next permission request, the change is logged, and it survives recovery.
- [ ] Agent tests cover forwarding the change to an agent that advertises the option, and making no call to one that does not.
- [ ] Unit and browser tests cover the pickers, the "next turn" note and the plain agent label, in en and zh-CN, light and dark.
