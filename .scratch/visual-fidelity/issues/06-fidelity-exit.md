<!-- SPDX-License-Identifier: Apache-2.0 -->
# 06 — Fidelity review and M15 exit

Status: resolved
Blocked by: 02, 03, 04, 05

## What to build

Compare every screen side by side with Variant D on the rich fixture and on this repository's data. Fix remaining drift. Record the comparison.

The maintainer compares Overview, Pipeline with the detail panel, Needs you and every dialog against D at 1440, 768 and 390px in both languages, and accepts the result before M15 exits.

Scope: fixes needed for acceptance, screenshots and exit evidence.

## Acceptance criteria

- [ ] The browser suite passes at 1440, 1024, 768, 390 and 360px in `en` and `zh-CN`, with light and dark at 1440 and 390px.
- [ ] Comments list each screen's side-by-side comparison and any accepted differences from D, with reasons.
- [ ] Comments record the maintainer's acceptance.

## Comments

**Coordinator, 2026-11-28:** The maintainer closed the v0.3 UI round on 2026-11-28. This exit walk-through was not run and is dropped, because v0.4 rebuilds these surfaces (docs/plan.md, ADR 0025). Resolved by maintainer decision, not by acceptance.
