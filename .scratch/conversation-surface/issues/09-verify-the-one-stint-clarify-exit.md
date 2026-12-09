# 09 — Verify the one-stint Clarify exit

Status: resolved
Blocked by: 04, 05, 06, 08, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43

## What to build

Complete Feature Clarify from its conversation with a developer’s signed-in agent. Record the observed evidence in this ticket’s Comments so the developer can verify the milestone against the stint history and Git. [M22 exit walkthrough](../spec.md#m22-exit-walkthrough)

## Acceptance criteria

- [x] Open a Feature work item in Clarify, preview the brief and start one signed-in stint. Record work item, branch, starting commit and stint ID. Answer the first question, using the structured panel if the probe shows this agent can send one; send a follow-up while the agent works and verify it is queued and received in the same stint. Exercise composer Stop during a turn, verify the stint remains open, then continue with a reply. No handoff or checkpoint occurs between replies.
- [x] Answer a live permission request on the step that asked for it. Expand the steps to inspect the command and reported project-memory edit. Before checkpoint, Diff identifies the preceding committed revision.
- [x] While the agent waits, choose **Approve and move to Spec**. Review the handoff, memory checklist and any newly discovered proposals in the same card, confirm Unresolved items and observe progress through checkpoint and approval. Verify the checkpoint on the work item branch and inspect the committed Diff. The handoff and questions use the interface language.
- [x] Verify recorded approval, current stage Spec and exactly one Clarify stint. Record checkpoint and approval commit IDs. End at approval.
- [x] On the same revision run the repeatable public-action and browser fixtures from the spec, separately from the signed-in walkthrough. Use the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, with both colour schemes at 1440 and 390 px. Save screenshots and check scrolling, reachable controls and focus return. [Frontend guide](../../../docs/agents/frontend.md)
- [x] Before merge the coordinator captures the same scenes in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Explain any scene the reference cannot represent.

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

**Coordinator, 2026-12-02 — repeatable checks at `cb98617` (tickets 13–18 merged):** Full unit suite 3,912/3,912 (two recovery-prompt expectations updated for the stage-close guidance in `bf669a8`). Full browser suite 820/820, including the questions, live-progress, steps-and-replies, stop-turn, close-stage and creation/brief specs at all widths, both languages, and dark at 1440 and 390 px. Typecheck, lint (14 warnings, 8 infos), format:check, `pnpm desktop:build` and `pnpm desktop:check` pass. The previous attempt on work item `label-request-kinds` (stint `9c11890b`) stopped before approval because the surface was rejected (see tickets 13–18) and does not count. The walkthrough reruns on the app built from this revision with a new Feature work item.

### 2026-12-03 — Coordinator: first signed-in walkthrough (partial)

The developer ran Feature Clarify with signed-in Codex 0.173.0 on revision fc38d90 (desktop app built from `stintwork/conversation-surface`):

- Work item `achive-work` ("归档已发布的工作项"), branch `stintwork/achive-work`, creation commit `6220ab1`, setup commit `0f4589f` (starting commit).
- Stint `40072512-97f4-413c-9e0f-1d8b452aad32`, the only Clarify stint. It finished.
- Three structured question requests, each answered in the panel. One plan permission, "Implement this plan?", was answered on its step.
- Memory edits to `GLOSSARY.md` and the new `docs/adr/0028-archive-shipped-work-items.md` were accepted in the close card.
- Commits: checkpoint `c008f05`, memory decisions `b65d62e` and `a6678b7`, approval `edbe821` ("Approve clarify gate for achive-work"). The current stage is Spec.

Not exercised in this run: sending a follow-up while the agent works, and composer Stop followed by a reply. The stint log has no `developer_message` or interruption events. The developer reported five problems, now fixed:
- 28: answers did not advance to the next question.
- 29: tool calls were not grouped and were too dense.
- 30: "实施" (Implement) on plan approval in a document stage.
- 31: the close action was easy to miss.
- 32: the stage change was invisible.

The developer also filed `folder-names-from-any-title` on main (deriving folder names from Chinese titles), outside M22.

After those tickets, the outside-sandbox full browser run passed 897 and failed 2, both motion specs that pass when run alone on this revision and on the baseline. Fixing the run also required:
- language-preference stubs in five specs that had leaked zh-CN into the shared e2e server;
- a mocked rewrite of the three-question click spec, which timed out with a real server in the worker.

A second walkthrough on the rebuilt app must cover follow-up, Stop, auto-advance, the resting close card and the stage divider.

### 2026-12-08 — Claude: walkthroughs 2–5 and exit

The developer ran four more signed-in Codex walkthroughs of the desktop app and on 2026-12-08 accepted the surface ("全部通过"). Their findings became tickets 33–43, all resolved.

**The exit stint.** Walkthrough 3 covers the exit test in one Clarify stint:

- Work item `adr-numbers-collide-across-branches`, branch `stintwork/adr-numbers-collide-across-branches`, starting commit `cc48694`, stint `6f828034`, the only Clarify stint.
- Three structured question requests, answered in the panel.
- A follow-up sent while the agent worked (2026-12-05 01:35:38Z) was queued. Stop at 01:36:02Z interrupted the turn and left the stint open; the queued reply was delivered in the same stint a second later.
- The plan permission was answered in the conversation at 01:37:31Z.
- The first approval failed collecting the handoff (ticket 41). On the fixed build the developer chose Retry and approved: the stint ended `finished` on 2026-12-07 at 06:12:56Z, with checkpoint `5eabcea`, memory decision `937a0d4` (ADR 0031 accepted) and approval `8c6093c`. The current stage is Spec.

**A command permission.** Walkthrough 4 adds a live command request:

- Work item `export-conversation`, starting commit `458f1b5`, stint `a0d43998`, the only Clarify stint.
- Four question rounds, a plan permission and a command permission. The command waited 55 seconds for its answer, which is why ticket 43 exists.
- Checkpoint `521eed3`, memory decisions `40669a8` and `910d88c`, approval `b60d805`. The current stage is Spec.

**Walkthrough 5**, on the app built from `1306752`, is the developer's acceptance of tickets 42 and 43. No new stint log from it was found on this machine, so the coordinator ran the new approvals with real Codex in a scratch project at the same revision: a follow-up during work, a command request approved on its row, the Spec banner and one-click approval. The stint ended `finished` with a checkpoint and a Spec approval, and the stage became Tickets.

**Repeatable checks at `1306752`:**

- Browser suite: 1,088 of 1,090. The two failures, `appearance` at 1440px in English and `motion-board` snapshot continuity, also fail on earlier revisions on this machine.
- Unit suite: 4,129 of 4,136. The seven failures are live-server tests timing out in teardown; ticket 27 records the cause.
- `pnpm desktop:build` and `pnpm desktop:check` pass.

**Reference comparison.** The six replay transcripts were played through both apps while the tickets were being built, with differences and dispositions recorded in each ticket: `question` and `showcase` (19, 23), `approval` (20, 24), `todo-list` and `multi-turn` (21), `command-output` (22), row sizes (34), and the approval surfaces (43). They were not all replayed again at `1306752`. The earlier screenshots were kept in a temporary folder that has since been cleared.
