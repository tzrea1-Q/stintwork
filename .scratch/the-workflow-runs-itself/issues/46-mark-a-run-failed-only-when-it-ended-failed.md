# 46 — Mark a run of commands failed only when it ended failed

Status: done
Blocked by: none

## What to build

A folded run of commands shows a red cross if any command in it exited with a non-zero status. Agents get such exits all the time: a search with no match, a test that is meant to fail first, one failing part of a long command line. In the twelve Implement stints of `parallel-ticket-rounds` 37 commands ended that way, and every ticket was still completed. The developer read the cross as "something went wrong here".

Ticket 34 asked for the reference's rule, "a failure mark if the latest tool failed", but `workRow` in `packages/web/src/work-item/timeline/rows.ts` marks any failure. Follow the reference: only the latest tool of the run counts, and its own icon is tinted instead of a second icon being added.

## Acceptance criteria

- [x] A settled run is marked only when its latest tool call failed. A run that recovered from a failure has no mark.
- [x] The mark is the row's leading icon in a muted destructive tint. The separate red cross is gone.
- [x] The mark explains itself: a tooltip and the accessible name say that the last command ended with an error.
- [x] Inside an expanded run, each failed command still shows its own state.
- [x] Unit tests for: failure then success, success then failure, and a thought after a failed tool. `work-groups.spec.ts` covers both a recovered and a failed run.

## Comments

Implemented the latest-tool failure rule and updated the browser cases for recovered and failed runs. Focused timeline, handoff and conversation unit tests passed (85 tests); web typecheck and Biome on changed files passed. Browser cases and visual verification were not run as instructed.

2026-12-21 Claude: Browser specs pass (work groups and 33 other specs that touch runs, handoffs or gates: 1055 cases). Checked screenshots at 1440 px in Chinese: a run that recovered has no mark, a run that ended failed has a tinted icon, and the failed command inside a recovered run keeps its own tint.
