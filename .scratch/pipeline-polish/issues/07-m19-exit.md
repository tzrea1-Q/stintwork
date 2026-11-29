<!-- SPDX-License-Identifier: Apache-2.0 -->
# 07 — M19 exit

Status: resolved
Blocked by: 01, 02, 03, 04, 05, 06, 08, 09, 10, 11

## What to build

The maintainer walks Pipeline on this repository's real data, at 1440, 768 and 390px in both languages and both colour schemes, and accepts the result. The walk covers:
- the toolbar, columns, cards and the Shipped lane;
- the detail panel's four tabs, docked, as a Sheet and full screen;
- the review overlay, Brief preview, Edit roadmap, Customise workflow and Mark as shipped.

Fix what the walk-through finds.

Scope: fixes needed for acceptance and exit evidence.

## Acceptance criteria

- [ ] The browser suite passes at 1440, 1024, 768, 390 and 360px in `en` and `zh-CN`, with light and dark at 1440 and 390px.
- [ ] Each finding in the spec is checked and recorded as fixed.
- [ ] Comments record the maintainer's acceptance.

## Comments

**Coordinator, 2026-11-28:** The maintainer closed the v0.3 UI round on 2026-11-28. This exit walk-through was not run and is dropped, because v0.4 rebuilds these surfaces (docs/plan.md, ADR 0025). Resolved by maintainer decision, not by acceptance.
