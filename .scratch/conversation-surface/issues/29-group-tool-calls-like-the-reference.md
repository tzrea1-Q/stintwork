# 29 — Group tool calls like the reference

Status: resolved
Blocked by: none

## What to build

The developer reported this from the M22 walkthrough on 2026-12-03: the agent's actions look ungrouped, dense and numerous, which is not how the reference feels. The coordinator rendered the real walkthrough stint (Codex, Clarify, 27 tool calls, 3 questions) and compared it with the reference source.

When "Worked for" is expanded, Stintwork lists every tool call as its own row: 21 commands, reads, edits, thought labels, and question asked/answered rows, one after another. Some commands show the `/bin/zsh -lc "…"` wrapper and others do not.

The reference (`apps/web/src/components/chat/MessagesTimeline.logic.ts` around the `work-toggle` rows, `packages/client-runtime/src/work-log/presentation.ts` `summarizeToolGroup`/`toolGroupSummaryKind`/`toolGroupAction`, and `apps/web/src/components/chat/TimelineWorkGroupRows.tsx`):
- Collapses each run of consecutive tool entries into one summary row. The run ends at an agent message, a question answer, a pending approval, an error, a todo list or a new attempt. The summary names the top two actions, for example "Ran 4 commands, read 2 files", and adds "performed N other actions" when there are more. A run with a single entry shows that entry's own row. A run made only of thoughts reads "Thought (×N)".
- Expands a summary row into a list limited to `min(18rem, 50dvh)` that scrolls inside itself, with the usual row rendering.
- Shows commands without the shell wrapper (`commandLabel.ts` `commandDisplayText`). The full command stays in the expansion.

Port this grouping into the folded turn and into the live turn. Questions and answers stay visible as their own rows between groups. Use Stintwork's vocabulary, and give the summary sentences in en and zh-CN. Follow the attribution rules of ADR 0026 for adapted source.

Two defects found in the same stint belong here too:
- The second "Worked for" row of the stint reads 37 min 31 s, which is the time since the stint started. A turn's duration must run from that turn's start, as the first turn's does.
- A tool row whose call never received a final update stays "处理中…" after its turn has ended. When a turn ends, a call that never completed shows as finished without status, as the reference does for stale calls.

## Acceptance criteria

- [x] Unit tests cover:
  - run boundaries;
  - summaries for single and mixed actions, including "other actions";
  - thought-only runs;
  - shell-wrapper stripping;
  - per-turn durations;
  - stale in-progress rows after the turn ends.
- [x] A browser fixture replays the walkthrough's event sequence (anonymized commands are fine) at 1440 and 390 px in en and zh-CN. The expanded turn shows summary rows, and a group's expansion scrolls within its limit.
- [x] The coordinator compares this with the reference on the same multi-tool transcript and records the result in Comments.

## Comments

### 2026-12-03 — Codex

Adapted consecutive work grouping and summaries from `apps/web/src/components/chat/MessagesTimeline.logic.ts`, `apps/web/src/components/chat/TimelineWorkGroupRows.tsx`, and `packages/client-runtime/src/work-log/presentation.ts`, plus shell-label handling from `packages/client-runtime/src/work-log/commandLabel.ts`, at reference revision f98130d9 under ADR 0026. Work groups expand into a bounded scroll region; questions, approvals, failures, plans, messages and recovery attempts remain boundaries. Completed turns suppress stale in-progress tool status. Turn timing now resets at each completed turn and starts handoff work at its finishing marker: the read-only walkthrough log's later fold measures 12.9 seconds rather than 37 minutes 31 seconds.

Web unit tests passed 1,244 cases, and core stint-log tests passed 49. Repository typecheck, lint and format:check passed. Playwright test discovery passed; changed specs are `walkthrough-grouping.spec.ts`, `timeline.spec.ts`, and `steps-and-replies.spec.ts`. The new fixture anonymizes the walkthrough sequence and covers 1440/390 px in English and Chinese. Browser execution and the same-transcript reference comparison remain for the coordinator.

### 2026-12-03 — Codex follow-up

Matched the reference action priority and updated the steps-and-replies spec to open the mixed group before checking reads. Chinese summaries now join action clauses naturally. Shell-label tokenization handles balanced mixed-quote splices and double-quoted shell bodies while retaining unbalanced or unsafe wrappers. Finished unnamed tool calls use the localized tool label instead of the live-working fallback. Added regression tests for the quoted command forms and unnamed stale call. The web suite passed 1,255 tests; typecheck, lint, format:check and Playwright discovery passed. Browser execution remains for the coordinator.

### 2026-12-03 — Coordinator

Verified outside the sandbox. I rendered the real walkthrough stint read-only in an isolated copy, at `cmp/walk29`, `cmp/walk32` and `cmp/walk32b` in the coordinator scratchpad:
- Runs between messages now fold into summary rows, for example "执行了 7 条命令、编辑了 2 个文件", and expand into a bounded list.
- Shell wrappers are stripped.
- The second fold reads 13 s instead of 37 min 31 s.
- The unnamed stale call no longer shows "处理中…".

This follows the reference's `work-toggle` grouping and `summarizeToolGroup` read for this ticket. The reference cannot replay this Codex transcript, so the comparison was against its source rules and the earlier same-content replays. The walkthrough-grouping, timeline and steps-and-replies specs pass.

### 2026-12-04 — Codex (single-entry follow-up)

Compared the real read-only walkthrough with the pinned reference’s visible-entry rule. Empty reasoning no longer counts as a work entry, and a single read call is selected as one work row before its locations can be expanded into separate entries. Nonempty reasoning still counts: for example, the walkthrough’s “Planning document placement” thought and following command form a two-entry group. Added folded and live unit coverage for single calls, empty reasoning and the nonempty-thought boundary. Adapted from `apps/web/src/components/chat/MessagesTimeline.logic.ts` at f98130d9. Browser replay remains for the coordinator.
