# 36 — Open proposed file changes from the close card

Status: resolved
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03. In the close card, the memory proposals list files such as "GLOSSARY.md · 修改" and "docs/adr/0028-….md · 新增". The files cannot be opened, so the developer cannot see what will be accepted or rejected.

Changes:
- Each proposed file in the close card opens its change against the stint's starting commit, in the existing diff rendering used by work item inspection (Diff tab). Show it inline in the card or in the inspection panel, whichever keeps the card's context and focus return.
- Markdown files also offer a rendered view of the new content, using the conversation's Markdown renderer. Switch between "差异" and "预览". Deleted files show the old content.
- Opening or closing a file does not change the memory decision or lose the checklist state.

## Acceptance criteria

- [x] Unit tests cover added, modified and deleted proposals, the Markdown preview toggle, and the decision state preserved across opening.
- [x] A browser spec opens a modified `GLOSSARY.md` and a new ADR from the close card at 1440 and 390 px, in en and zh-CN, switches to preview, and returns focus to the file button.

## Comments

### 2026-12-03 — Codex

No implementation or verification yet. The close-stage preview currently supplies paths, kinds and hashes, but no file content; the diff and Markdown preview still need to be wired to the starting commit and tested.

### 2026-12-03 — Codex (continued)

Close-stage proposal preview now includes the starting and current contents. File disclosures render the existing inspection diff and allow Markdown preview, including old content for deleted files, without changing the decision checkbox. Added added/modified/deleted unit checks and expanded `conversation-memory.spec.ts` for both file types, languages, viewport sizes and focus. Browser checks remain for the coordinator.

### 2026-12-04 — Coordinator

Verified outside the sandbox. After the final fixes, the full browser suite passed 897 of 899. The two failures were the known motion specs, which pass when run alone. The affected specs then passed 92/92.

I rendered the second walkthrough stint (`4ea1493f…`) read-only in an isolated copy; the screenshots are `cmp/walk37` in the coordinator scratchpad. On it:
- Only the turn's final message shows copy and time.
- Rows are 24 px with a 28 px pitch, and conversation text is 14 px with a 22.75 px line height. These match the live reference measured on the showcase replay: rows 14 px / about 23 px with a 28 px pitch, paragraphs 14 px / 22.75 px, timestamps 12 px / 16 px.
- The plan step reads "已批准：按计划写入文档".

The close-card diff and preview and the unresolved confirmation are covered by the browser specs. The developer will recheck them on the rebuilt app.
