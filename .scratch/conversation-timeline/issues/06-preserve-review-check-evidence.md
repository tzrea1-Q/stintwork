# 06 — Keep check evidence and overrides with the right Review round

Status: resolved
Blocked by: 04, 05

## What to build

Let the developer distinguish what a round actually checked from what passed later, and see what risk the developer accepted at approval. [Stories 9 and 12–14](../spec.md#review-rounds-and-checks) · [Decision 0034](../../../docs/adr/0034-approve-review-over-failed-checks-with-a-reason.md)

## Acceptance criteria

- [x] Attach historical results, excerpts and output only when the execution can be traced to that round. Neither check name plus commit nor chronological proximity proves identity. Label latest-only evidence as latest; mark unverifiable details unavailable without archiving runs or reconstructing missing evidence.
- [x] Fail a check, then rerun it on the same commit with different output and a pass. After refresh and replay, the older card inherits neither the new result nor its output. Verify a traceable execution still reveals its own available details.
- [x] Exercise the existing Review approval path. Only failed checks as the sole unmet condition allow an override with a nonblank reason. Reject whitespace, stale evidence, undecided findings and other unmet conditions.
- [x] Verify the failed names, their commits and original reason in both the approval commit and conversation. A later pass does not remove the warning or change that record. Check the collapsed warning, expanded details and accessible labels in English and Simplified Chinese.

## Comments

**2026-12-18 · Implement.** Checks before re-review now record the fix stint ID in the existing execution log. The snapshot verifies the work item, fix and checkpoint. An older execution can still be identified by its matching re-review intent. Without either link the round reports unavailable results. The latest checks remain separate and full output is requested by execution ID. No archive or history migration was added.

Review now lists the failed checks and their commits before approval. The gate and conversation use the configured commands to identify failures. Blank reasons are rejected and the original nonblank reason is preserved in the approval commit and conversation. The warning survives a later pass.

- 511 distinct focused Vitest cases passed across core (122), web (229) and server (160). The server suites covered checks, project snapshots, Review rounds, local gates and GitHub gates. The sandbox denied a WebSocket listener. Checks and project snapshots passed outside the sandbox with polling. After adding legacy intent handling, eight focused Review gate cases passed again. The fake ACP agent and real check commands exercised a failure and pass on one commit, separate output, restart and loss of the legacy link. Both local gate and close-stage approval preserved two failures and a multiline reason after rerun and restart.
- Chrome Playwright passed 57 cases in Review rounds, Review blockers and system events with one worker after a parallel run timed out scrolling a log. The 12 failed-check dialog cases passed again with explicit list and settled-dialog assertions. Intercepted snapshots, WebSocket updates, stint replay and output responses covered the collapsed warning, keyboard expansion, original reason, excerpts and execution-specific output in English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px, both colour schemes at 1440 and 390, plus system events at 360. Inspected screenshots at 1440 and 390 in both languages. Artifacts remain uncommitted in `packages/web/coverage/e2e/ct06-verified` and `ct06-dialog`.
- Core and web builds, workspace and web typechecks, lint (14 warnings, 9 infos), changed-file Biome formatting and `git diff --check` passed. No full suite was run. Coordinator browser review and the ticket 10 walkthrough remain separate.
