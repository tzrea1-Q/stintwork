# 13 — Keep the developer's model and permission choices

Status: ready-for-agent
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the developer switched the model three times during running stints. The stints route queued each switch until the turn ended (`queueSetting`), each stint then finished unattended, and `nextStartSettings` (`packages/server/src/next-start-settings.ts`) uses only applied settings, so the next automatic stint started with the old model. The picker briefly showed the new value and snapped back with no explanation.

## Acceptance criteria

- [ ] A model, effort, speed or permission choice the developer makes during a stint is the work item's choice from then on. If the stint finishes before the choice is applied, the next stint starts with it, including automatic starts after a gate, between tickets and for a fix or re-review. Starting a stint records which choice it used.
- [ ] While a choice waits for the turn to end, the picker keeps showing it with a localized "applies after this turn" note, and the conversation records it when it is applied or carried into the next stint. Choosing the current value again cancels a waiting choice.
- [ ] Fake ACP public-action tests cover a switch during a ticket stint that finishes unattended, a switch before a gate approval and a restart while a switch is waiting. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
