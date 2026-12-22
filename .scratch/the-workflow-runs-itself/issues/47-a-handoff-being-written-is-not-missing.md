# 47 — A handoff being written is not a missing handoff

Status: done
Blocked by: none

## What to build

When a stint finishes, Stintwork asks the agent for its handoff. That takes 7 to 15 seconds. As soon as the first words arrive, the conversation shows the warning "Handoff unavailable" / "交接不可用", with the text being written inside it. The warning then disappears when the handoff is recorded. Nothing was wrong.

`HandoffCard` takes `!stint.handoff` as missing even while the stint is running. It can only be missing once the stint has ended.

## Acceptance criteria

- [x] While a stint is running, a handoff being written shows as a neutral event, "Collecting the handoff…" / "正在收集交接…", with the text available on opening. No warning colour, icon or "unavailable" wording.
- [x] When the stint ends with a handoff, the same place becomes the normal handoff event. No warning shows in between, including while the ended stint's history is loading.
- [x] A stint that ended without a handoff still shows the warning and its reason.
- [x] Unit tests cover the three states and the moment the stint stops being active.

## Comments

Focused timeline, handoff and conversation unit tests passed (85 tests), including the active-to-ended transition with history pending. Web typecheck and Biome on changed files passed. Browser and visual verification were not run as instructed.

2026-12-21 Claude: Checked in a screenshot of a finishing stint: a neutral "正在收集交接…" row.
