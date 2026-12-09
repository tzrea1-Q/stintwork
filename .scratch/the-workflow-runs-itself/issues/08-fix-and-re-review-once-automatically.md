# 08 — Fix and re-review once automatically

Status: ready-for-agent
Blocked by: 05, 07

## What to build

Extend unattended completion from 05 to Review and fix stints and use 07's fix-in-Review path for one automatic round. In `stints.ts`, findings and handoff are collected as the stint ends, so a valid report cannot be the trigger to finish it; `checks.ts` currently starts checks separately and records restart interruptions. Use the durable intent from 03 for each authorized transition and keep developer decisions at the gate. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] A Review or fix turn that ends normally with no queued reply, question, plan or permission finishes unattended and collects its handoff and checkpoint. Review also collects a commit-bound findings report; a missing or invalid report stops at the gate with its reason and Retry. No phrase in a message is treated as completion.
- [ ] An initial Review without findings reaches its evidence gate without a fix. With findings and an implementation stage, all open findings go to one fix stint in Review. If its handoff has Unresolved items, stop at the gate and show them; otherwise run configured checks and one re-review against the fix checkpoint. Failed checks and stale evidence remain visible and block approval.
- [ ] A re-review ends at the Review gate with findings and evidence. The developer decides findings or explicitly sends another fix; no second automatic round, automatic acceptance, push, PR or merge occurs. An evidence gate without an implementation stage offers finding decisions without a fix.
- [ ] Fake ACP public-action tests cover both report outcomes, pending requests, fix Unresolved, checks, one-round limit and a developer-requested further fix. Browser specs cover these conversation states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
