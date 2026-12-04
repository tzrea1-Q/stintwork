# 36 — Open proposed file changes from the close card

Status: ready-for-agent
Blocked by: none

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03. In the close card, the memory proposals list files such as "GLOSSARY.md · 修改" and "docs/adr/0028-….md · 新增". The files cannot be opened, so the developer cannot see what will be accepted or rejected.

Changes:
- Each proposed file in the close card opens its change against the stint's starting commit, in the existing diff rendering used by work item inspection (Diff tab). Show it inline in the card or in the inspection panel, whichever keeps the card's context and focus return.
- Markdown files also offer a rendered view of the new content, using the conversation's Markdown renderer. Switch between "差异" and "预览". Deleted files show the old content.
- Opening or closing a file does not change the memory decision or lose the checklist state.

## Acceptance criteria

- [ ] Unit tests cover added, modified and deleted proposals, the Markdown preview toggle, and the decision state preserved across opening.
- [ ] A browser spec opens a modified `GLOSSARY.md` and a new ADR from the close card at 1440 and 390 px, in en and zh-CN, switches to preview, and returns focus to the file button.

## Comments
