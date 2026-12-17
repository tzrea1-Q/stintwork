# 29 — Show commands and work like the reference

Status: resolved
Blocked by: 28

## What to build

In the maintainer's second walkthrough (2026-12-17), commands during a stint "do not display well", and the conversation does not separate the agent's work from its key output clearly enough. Our rendering differs from the reference in these ways:

- **Work group summary.** Ours reads like "执行了 1 条命令、编辑了 1 个文件，另有 2 项操作" in foreground colour at message size, so it reads like a message. The reference's work group header is "Working for 19s" or "Worked for 720ms ⌄" in muted colour. It has a timestamp at the right and a rule under it, and collapses to just that header once the turn ends.
- **Command rows.** Ours shows a second line of raw identifiers and states ("scene-command · 执行 · 待处理"), then repeats the command in a grey box. The reference's row is the `>_` icon and the command in muted text, truncated, with a timestamp and chevron at the right. While it runs, the label reads "Running {program}". Expanded, it shows the command syntax-highlighted in monospace without a box, then the output in muted monospace.
- **Other work rows.** The reference's rows are icon plus muted text ("Read server/package.json", "Read 2 files", "Tasks 3/3"), each with a right-aligned chevron. Expanded reads show the path, then the content.
- **Messages.** The agent's messages are the only foreground prose at body size, so they stand out from the muted work rows above and below them.

Port the rendering from the reference files we already cite under ADR 0026 so that the result matches, not only the logic:

- `TimelineWorkGroupRows.tsx`
- `TimelineWorkEntryRow.tsx` and `.logic.ts`
- `ShellCommandBlock.tsx`
- `CommandOutputPanel.tsx`
- `TimelineToolActivityIcon.tsx`
- `TimelineAssistantRows.tsx`
- `TimelineRowParts.tsx`

Reference screenshots from its dev replay are outside the repository in the maintainer's local `reference-shots/` folder:
- `t3-command-expanded.png`: the work group expanded;
- `t3-command-output.png`: a command row expanded with output;
- `t3-todo-expanded.png`: reads expanded;
- `t3-showcase.png`: a turn in progress.

## Acceptance criteria

- [x] The work group header, command rows (running, finished, failed, expanded with output) and other work rows match the reference screenshots in layout, colour roles (muted work, foreground messages), sizes, icons, truncation, timestamps and chevrons. Stintwork-only rows (stage dividers, handoff, checkpoints) keep their content but use the same muted row style.
- [x] No raw identifiers or internal state words appear in work rows. A command is never shown twice in the collapsed view.
- [x] The localized labels follow the reference's wording: "工作了 {duration}" / "Worked for {duration}" and "正在运行 {program}" / "Running {program}".
- [x] Browser specs render scenes matching each reference screenshot at 1440 and 390 px in en and zh-CN, both colour schemes, with screenshots and assertLayout. Existing timeline, steps and live-progress specs are updated. The coordinator compares them side by side with the reference screenshots before this ticket is resolved. Apply the [frontend guide](../../../docs/agents/frontend.md).

2026-12-17 Codex: Slice A consolidates the work header and retains its action summary as an accessible description. Adapted behavior from `TimelineWorkGroupRows.tsx`, `TimelineWorkGroupRows.logic.ts`, and `TimelineRowParts.tsx`; command presentation and browser visual acceptance remain for later slices.

2026-12-17 Codex: Slice B adapts work-row presentation from `TimelineWorkEntryRow.tsx`, `TimelineWorkEntryRow.logic.ts`, `ShellCommandBlock.tsx`, `CommandOutputPanel.tsx`, and `TimelineToolActivityIcon.tsx`; existing shell highlighting is reused. Work event timestamps and exit codes are not present in the current event schema.

2026-12-17 Codex: Slice C adds grouped-read disclosure, muted chevrons, question alignment, and preserves tool event timestamps through log projection; browser coverage remains unrun in this environment.

2026-12-17 Codex: Restored accessible command output and full running-command names; updated timeline browser assertions and added the running work scene. Browser checks await coordinator execution.
- 2026-12-17 — Claude: Compared `work-rows` screenshots side by side with `t3-command-expanded.png`, `t3-command-output.png`, `t3-showcase.png` and `t3-todo-expanded.png`. Fixed the expanded command block to the reference's panel layout (no indent, 13 px code at relaxed line height, `max-h-64`), and pointed `timeline.spec.ts` at the latest completed turn now that collapsed turns share the "Worked" name. Results: web unit 1,567; core plus touched server tests 1,165; full browser suite 1,565 passed, 62 failed, all in `agent-preparation`, `create-with-model` and `dialogs` at the Escape-then-focus assertion tracked in ticket 30 (`agent-preparation` passes 98/98 alone).
