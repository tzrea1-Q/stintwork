# 15 — Render steps and replies

Status: resolved
Blocked by: none

## What to build

Replace the conversation's per-event `packages/web/src/StintStream.tsx` rendering for live and replay with reference-adapted rows. Adapt `apps/web/src/components/chat/TimelineWorkEntryRow.tsx` (`SimpleWorkEntryRow`) and `TimelineWorkEntryRow.logic.ts` (`buildToolCallExpandedBody`, `workEntryIconName`); expanded `TimelineWorkGroupRows.tsx` (`WorkGroupSection`); `ShellCommandBlock.tsx`, `CommandOutputPanel.tsx`, `DiffStatLabel.tsx`; `TimelineAssistantRows.tsx` (`AssistantTimelineRow`, `ProposedPlanTimelineRow`), `MessageCopyButton.tsx`, `ProposedPlanCard.tsx`, `TimelineUserMessageRow.tsx` (`UserMessageRow`); and `apps/web/src/components/AnimatedHeight.tsx`. Retain the existing row model and follow behaviour.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Expanded groups show individual steps with tool icons, commands and scrollable output, file edits and diff statistics. Assistant messages offer copy, plans use a readable plan card, and developer messages are bubbles. Expand and collapse animates with Stintwork motion tokens and respects reduced motion. Live and replayed stints, including old logs and late updates, produce the same ordering and detail.
- [ ] Unit-test row rendering, command/output and edit details, copy, plan, keyboard disclosure and live/replay equivalence; preserve permissions, scroll anchoring and existing event information.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments


**Codex, 2026-12-02:** Implementation is unfinished. Added compact expandable work rows for the live tail and expanded groups, retained tool status, locations and normalized output, and added an assistant message copy control. Live work groups now remain flat across intervening messages and plans. Adapted reference files: `apps/web/src/components/chat/TimelineWorkEntryRow.tsx`, `TimelineWorkEntryRow.logic.ts`, `CommandOutputPanel.tsx`, `MessageCopyButton.tsx`, and `MessagesTimeline.logic.ts` at the pinned commit. Focused timeline tests passed (34 tests); lint passed with 14 warnings and 8 infos; format check passed; Playwright `--list` collected 736 tests after building core. Web typecheck passed after fixing an initial failure. Full web suite and full workspace typecheck were started; consult the handoff for their final results. Remaining: complete reference rendering and information preservation, accurate edit statistics, plan summary/card, animated disclosures and reduced motion, copy and all-kind/live/replay/legacy tests, the requested Playwright spec and selector updates, browser screenshots and coordinator comparison. No acceptance criterion is claimed complete. Status unchanged; no commit.

**Codex, 2026-12-02 — continued:** Added individual live and expanded work rows, disclosed normalized command output and permission details, line-diff statistics, localized plan summary and status/priority card, token-based work and plan disclosures, assistant copy controls and developer bubble styling. Added coverage for tool kinds, statistics, plan disclosure, copy, keyboard and reduced motion; updated existing timeline/stream expectations and added `e2e/steps-and-replies.spec.ts` for the large fixture across the requested viewport, language and scheme matrix. Adapted reference files at `f98130d9b5518d36d789b0c718ba7e96a55c4397`: `TimelineWorkEntryRow.tsx`, `TimelineWorkEntryRow.logic.ts`, `TimelineWorkGroupRows.tsx`, `MessagesTimeline.logic.ts`, `CommandOutputPanel.tsx`, `DiffStatLabel.tsx`, `TimelineToolActivityIcon.tsx`, `TimelineAssistantRows.tsx`, `MessageCopyButton.tsx`, `ProposedPlanCard.tsx`, `TimelineUserMessageRow.tsx`, and `AnimatedHeight.tsx` (paths under `apps/web/src/components/`, with chat components under `chat/`). The `diff` package provides accurate line alignment where the existing bounded diff may count unchanged lines as edits; its BSD notice is included.

Checks: Web unit suite passed (112 files, 1,148 tests); workspace typecheck, lint (14 warnings, 8 infos), format:check and `git diff --check` passed. Playwright `--list` collected 748 tests. The browser spec could not start: the sandbox rejected the web server's bind to `127.0.0.1:4178` with `EPERM`. No browser screenshots or coordinator side-by-side/motion review were produced. The developer confirmed the existing `rawInput` boundary: retain only the command or path and do not persist additional raw input. Status remains unchanged; no commit was made.

**Codex, 2026-12-02 — disclosure and spacing follow-up:** The supplied failure contexts show the plan and work-group controls still collapsed. Both specs called `.focus()` on a descendant text span; it is not focusable, so Enter never reached the summary. The plan assertion failed before the command click, and the finished group was never opened. Updated the specs to focus the accessible summary controls and assert focus. Added regression checks for keyboard expansion of a finished group and pointer expansion of the plan and command under full and reduced motion. Removed the hidden copy control from document flow and tightened conversation message padding and Markdown margins, adapting the row rhythm from `apps/web/src/components/chat/MessagesTimeline.tsx` at the pinned revision. The developer confirmed that full raw input must not be persisted; command/path retention is unchanged.

Checks: Web unit suite passed (112 files, 1,153 tests); workspace typecheck, lint (14 warnings, 8 infos), format:check, and `git diff --check` passed. Re-running the three Playwright specs in this sandbox failed before tests because binding `127.0.0.1:4178` returned `EPERM`; the corrected browser cases, screenshots and coordinator visual/motion comparison remain to be run outside the sandbox. Status remains unchanged; no commit was made.

**Codex, 2026-12-02 — reference rhythm follow-up:** The developer reported 32/32 passing cases outside the sandbox across `steps-and-replies`, `timeline` and `live-progress` after the disclosure fix. Compared the supplied round-three capture against the pinned reference and adjusted conversation message padding and alignment, placed chevrons immediately after labels including permission and preparation/recovery disclosures, and limited timeline dividers to worked/working headers. Added browser geometry assertions for alignment, breathing room, chevron placement and absent work-row borders. These new visual/geometry changes have not yet been run in a browser outside the sandbox; the coordinator's side-by-side and motion review remains outstanding. Raw input remains limited to the command and path as the developer directed.

Checks for the rhythm follow-up: Web unit suite passed (112 files, 1,154 tests); workspace typecheck, lint (14 warnings, 8 infos), format:check and `git diff --check` passed. Playwright `--list` collected all 32 cases in the three relevant specs. The new geometry assertions and revised visual rhythm still require an outside-sandbox browser run and coordinator comparison; the earlier reported 32/32 result predates this follow-up. Status unchanged; no commit was made.

**Coordinator, 2026-12-02 — side-by-side check, merged:** I compared the reference replay scenes `showcase` (a live turn of step rows: thought, "Tasks 1/3 · …", read, edit), `todo-list` and `command-output` with `e2e/steps-and-replies.spec.ts` at 1440 en light and 390 zh-CN dark.

Matches the reference:
- Each step is a compact row with its tool icon: the plan "Tasks 0/1 · Scene task", a command, and an edit with +/- stats.
- Expanding a step shows the plan card or the command output.
- Developer replies are bubbles, and agent messages have a copy button.
- Disclosure rows put the chevron right after the label.
- Only the turn header draws a divider, and messages share one left edge with the work rows.

Four review rounds fixed the following:
- The specs focused a non-focusable span.
- Messages had about 60 px of empty space after them, and later touched the dividers.
- Message text sat 4 px right of the work rows.
- Some chevrons sat at the far right edge.
- Every work row drew a divider.

Raw tool input stays limited to the command and path, by decision.

Left to other tickets:
- The request area's permission buttons (tickets 13 and 17).
- The header Stop (ticket 16).

Checks: steps-and-replies, timeline and live-progress pass 32/32 outside the sandbox. The web unit suite passes 1,154 tests (Codex).
