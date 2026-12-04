# 29 — Group tool calls like the reference

Status: ready-for-agent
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

- [ ] Unit tests cover:
  - run boundaries;
  - summaries for single and mixed actions, including "other actions";
  - thought-only runs;
  - shell-wrapper stripping;
  - per-turn durations;
  - stale in-progress rows after the turn ends.
- [ ] A browser fixture replays the walkthrough's event sequence (anonymized commands are fine) at 1440 and 390 px in en and zh-CN. The expanded turn shows summary rows, and a group's expansion scrolls within its limit.
- [ ] The coordinator compares this with the reference on the same multi-tool transcript and records the result in Comments.

## Comments
