<!-- SPDX-License-Identifier: Apache-2.0 -->
# Derive local work item folder names from any valid title

The M6 creation flow required developers to supply a folder name for a Chinese-only title. It avoided a transliteration dependency because of its size and the risk of misreading names. We accept the cost of bundling version-pinned, licence-compatible transliteration data so developers get a suggestion offline and can correct an approximate reading when it matters. [M6 folder name decision](../../.scratch/ui-language/issues/07-chinese-only-titles-create-work-items.md)

For local Markdown work items, the desktop app, the interface opened by `npx stintwork` and the local creation API share the rules in core's `deriveWorkItemSlug`. The title stays in its original language. GitHub-tracked work items use `github-<parent-number>` for stable branch, stint and roadmap references. [GitHub tracker decision](0013-github-issues-tracker.md) · [GitHub tracker spec](../../.scratch/github-tracker/spec.md)

Use lowercase ASCII letters and digits separated by single hyphens, up to 48 characters. Render Chinese as tone-free pinyin with a hyphen between syllables (`修复登录` becomes `xiu-fu-deng-lu`) and transliterate other scripts where possible. If a valid title such as `🚀` yields no letters or digits, use `work-item-YYYY-MM-DD` with the local calendar date on the machine hosting the project. Blank or multiline titles still fail title validation.

When an automatic name is taken, choose the first available suffix starting at `-2`, shortening the base as needed to keep the entire name within 48 characters. If another creation takes the previewed name, use the next available name and show the actual path on success. A developer who supplies a name chooses an exact path. If it is taken, keep the input and report the conflict.

The creation form shows the generated path as quiet text under the title, with an **Edit** action that opens the folder name field. Once the developer edits the name, changing the title or collapsing the field preserves their input. An empty edited name shows a required-field error. Choosing **Restore automatic naming** makes the folder name follow the title again.
