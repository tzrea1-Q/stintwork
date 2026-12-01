# 09 — Verify the one-stint Clarify exit

Status: ready-for-agent
Blocked by: 04, 05, 06, 08, 10, 11, 12

## What to build

Complete Feature Clarify from its conversation with a developer’s signed-in agent. Record the observed evidence in this ticket’s Comments so the developer can verify the milestone against the stint history and Git. [M22 exit walkthrough](../spec.md#m22-exit-walkthrough)

## Acceptance criteria

- [ ] Open a Feature work item in Clarify, preview the brief and start one stint. Record the work item, branch, starting commit and stint ID. Answer the first question in the composer, then send a follow-up while the agent works. Observe it queued and then received. Verify the agent uses both answers in the same stint without an intervening handoff or checkpoint.
- [ ] Answer a live permission request in the composer area. Expand the surrounding steps to inspect the command and reported project-memory edit. Open Diff before the checkpoint and verify it still identifies the preceding committed revision.
- [ ] Choose Finish once the agent is waiting and the queue is empty. Read the handoff, verify its checkpoint on the work item branch and inspect the updated committed Diff. Decide each memory proposal in the composer area. Observe what the gate still requires before the final decision.
- [ ] The developer approves Clarify from the conversation, confirming any remaining Unresolved items. Verify the recorded approval, current stage of Spec, and exactly one Clarify stint for this walkthrough. Record the checkpoint and approval commit IDs. End the walkthrough at approval.
- [ ] On the same revision, run the repeatable public-action and browser fixtures from the spec. Record actual results separately from the signed-in walkthrough. Check 1440, 1024, 768 and 390 px in English and Simplified Chinese, with both colour schemes at 1440 and 390 px. Save screenshots and check long-output scrolling, reachable composer and decision controls, and focus return from the narrow sheet. [Repeatable checks](../spec.md#repeatable-checks) · [Frontend guide](../../../docs/agents/frontend.md)
- [ ] Rerun on the reworked surface; the agent’s questions and handoff are in the interface language.

## Comments

**Coordinator, 2026-11-30 — repeatable checks at `5c7c62f`** (recorded apart from the signed-in walkthrough, which is still to come):

- Unit and public-action tests: 232 files and 3,715 tests pass, including the conversation-stint, reply, Finish, restart-recovery and gate-confirmation actions.
- Browser suite: 691 of 692 pass. The one failure is `motion-board.spec.ts` "board snapshot continuity at 1440px", a long-task budget miss under full-suite load. It passes alone with `--workers=1` (4/4).
- The conversation specs run at 1440, 1024, 768 and 390 px in en and zh-CN; `feature-styling.spec.ts` also covers dark at 1440 and 390 px. They cover the stint, grouped steps and inline permissions, the right panel and narrow sheet, memory proposals, the gate, confirming Unresolved items, the approval divider and recovered replies. Screenshots were audited by the coordinator per ticket (see tickets 01–08). They show long output scrolling inside its own boxes, the composer and decision controls reachable, and focus returning from the narrow sheet (ticket 06 spec).
- Typecheck, lint (14 warnings and 8 infos, as on main) and format:check pass. `pnpm desktop:build` and `pnpm desktop:check` pass. The app the developer uses for the walkthrough is built from this revision.

**Coordinator, 2026-12-01:** The first walkthrough attempt (stint `d7f58e19`) ended `preparation-failed` with "Start connection closed during preparation." Cause: the snapshot showed the active stint during preparation, which unmounted the Start button that owned the start request; the request aborted, so the server cancelled setup. Fixed in `6bd7825`: one brief preview owner per drawer, covered by `e2e/conversation-start.spec.ts`. The spec fails on the previous revision. The same commit moves Mark as shipped from a new item's footer into the header's "…" menu. Repeatable checks at `6bd7825`: 3,717 of 3,718 unit tests pass (the Grok attention test timed out in teardown under load and passes alone, 6/6), and 699 of 700 browser tests pass (the `motion-board` long-task flake). The walkthrough restarts on the app built from `6bd7825`. Attempt `d7f58e19` never got past preparation and doesn't count as the walkthrough's Clarify stint.

**Coordinator, 2026-12-01 — signed-in walkthrough on `6bd7825`:** Work item `the-workflow-runs-itself`, branch `stintwork/the-workflow-runs-itself`, starting commit `017c298`, stint `c72f9cb9` (Codex 0.172.0, adapter 2.1.1). The developer answered in the composer twice. Both replies were queued and then delivered in the same stint, with no intervening handoff or checkpoint. One permission request was answered inline. The developer finished the stint, which produced checkpoint `fb6bc24` (GLOSSARY.md and ADR 0029). Both memory proposals were accepted (`bc3a8e8`, `dd704d7`). Clarify was approved from the conversation with Unresolved items confirmed (`792c276`, `unresolvedConfirmed: true`). The stage is now Spec, and this walkthrough has exactly one Clarify stint.

The mechanics pass, but the developer rejected the surface:
- A failed preparation attempt is shown in full at the top. The conversation opens at the oldest stint.
- The agent's question is buried among step and usage rows.
- The agent spoke whichever language the developer last typed, not the language set in settings.
- The layout is far from the pinned T3 Code reference. No file was adapted under ADR 0026, and audits compared only against the spec and Variant D.
- Requests (question, permission, Finish, memory proposals, gate) each appear in a different place.

Tickets 10–13 rework the timeline, unify requests in the composer area and pass the language to the agent. This ticket stays open. The walkthrough reruns on the reworked surface.

**Coordinator, 2026-12-01 — repeatable checks at `5d8bf3f` (tickets 10–12 merged):** Full unit suite 3,775/3,775. Full browser suite 721/724; the three `motion-*`/`appearance` failures pass alone (10/10). Each ticket was audited on the maintainer's real stint log and work item (see tickets 10 and 11). `pnpm desktop:build` and `pnpm desktop:check` pass. The walkthrough rerun uses the app built from this revision.
