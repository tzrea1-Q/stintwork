# 57 — Recording a decision keeps the round going

Status: needs-triage
Blocked by: none

## What to build

After Codex resolved the merge conflicts of `parallel-ticket-rounds`, the checks started on its checkpoint. The developer was then asked to accept two changed decision records. Each answer committed `review.yaml` on the work item branch, 12 and 16 seconds after the checks had started. As a result:

- When `test` ended after 33 minutes, the other four checks were marked failed in 11 to 13 ms with "The worktree changed during checks". None had run.
- The re-review did not start, because HEAD was no longer the fix checkpoint (`checkpoint-moved`).
- The gate showed "Checks did not pass: test, lint, typecheck, build, format:check" and "Review evidence is stale or unavailable". Approve was disabled, and the way forward was a small secondary button below the message box.

Stintwork's own record was treated as a change to the work. The gate already treats evidence as current when only such records changed (`evidenceStale`).

The two questions were also unnecessary. ADRs 0033 and 0042 had changed on main and arrived with the merge. The agent had not proposed them.

## Acceptance criteria

- [ ] Checks and the re-review continue when the only commits since the checkpoint are Stintwork's own records for this work item, using the same rule as `evidenceStale`. Any other change still stops them.
- [ ] After a merge-conflict fix, a project memory change that is identical to the merged main is not a memory proposal. A resolution that differs from both sides still is.
- [ ] When checks stop because the worktree changed, the checks that did not run are shown as not run, not as failed.
- [ ] When the re-review cannot start because the checkpoint moved, the gate card offers "Review the current commit" as its primary action. One click starts it.
- [ ] "Start Review stint" and every other stage start stand in the request card or start card. No action button stands below the message box in the conversation.
- [ ] Server tests cover a decision recorded during checks and a memory file brought in by a merge. A browser spec covers the card in both languages.
