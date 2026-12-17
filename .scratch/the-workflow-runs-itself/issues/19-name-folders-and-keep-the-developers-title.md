# 19 — Name work item folders automatically and keep the developer's title

Status: resolved
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), a Chinese title produced no folder name and the developer had to type one. The parked work item `folder-names-from-any-title` settled the rules in its Clarify stage (its draft ADR on branch `stintwork/folder-names-from-any-title`, `docs/adr/0028-derive-work-item-folder-names-from-any-title.md`). Adopt that decision here as a new ADR with the next free number on this branch, with the change below, and add its GLOSSARY entry for **Folder name**. This ticket replaces that parked work item.

The change from the draft: the creation form does not show a folder name field. The generated path appears as quiet text under the title, with an **Edit** action that opens the field for a developer who wants an exact name.

## Acceptance criteria

- [x] `deriveWorkItemSlug` follows the ADR: tone-free pinyin for Chinese with hyphens between syllables, transliteration for other scripts where possible, `work-item-YYYY-MM-DD` when nothing usable remains, a 48-character limit and `-2`, `-3` suffixes when taken. The transliteration data is version-pinned and licence-compatible, and it works offline. The desktop app, `npx stintwork` and the creation API share it.
- [x] A title in any language creates a work item without the developer typing a folder name. If the previewed name is taken by the time the form is submitted, creation uses the next free name and shows the actual path. An edited name is exact and reports a conflict instead of renaming.
- [x] The work item's title is the one the developer gave at creation (`workflow.yaml` `title`), wherever it is shown. Today the index prefers the spec's first heading (`packages/core/src/work-items.ts`), so the walkthrough's Chinese title was shown as the agent's English spec heading. The spec heading is used only for a work item without a `workflow.yaml` title.
- [x] Unit tests cover Chinese, mixed Chinese and English, Japanese, emoji-only and over-long titles and suffixing. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-14 — Claude: Implemented by Codex (`6cf84b2`, `1c13c85`) and verified outside the sandbox.
- `deriveWorkItemSlug` uses `transliteration` 2.7.0 (MIT, exact version): "修复登录" becomes `xiu-fu-deng-lu`, a title with nothing usable becomes `work-item-YYYY-MM-DD`, names stay within 48 characters, and taken names get `-2`, `-3`. Suffixing skips only names held by clean tracked work items; empty directories, dirty paths, reservations and retry mismatches still refuse. [ADR 0035](../../../docs/adr/0035-derive-work-item-folder-names-from-any-title.md) adopts the parked work item's decision; `folder-names-from-any-title` is superseded.
- The form previews the name through the server, so the transliteration data stays out of the web bundle (2,622,277 → 2,621,988 bytes). The path is quiet text with Edit, outside the status region; Restore automatic naming returns to the generated name.
- The work item's title is its `workflow.yaml` title; the spec's first heading is only a fallback.
- Checks: core creation, index and project tests (150), `create-work-item.test.ts` (62), `dialogs.spec.ts` (168) and `create-and-start.spec.ts`. I reverted an edit to a dated comment in ui-language ticket 02.
