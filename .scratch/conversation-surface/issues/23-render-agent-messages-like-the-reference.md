# 23 — Render agent messages like the reference

Status: resolved
Blocked by: 21

## What to build

The reference renders fenced code with syntax highlighting, a language label and copy and wrap buttons. Tables have horizontal rules and a quiet header, and each finished agent message has an action row with copy and time. Stintwork renders plain grey code, fully bordered tables and no message actions.

Adapt `apps/web/src/components/chat/MarkdownCodeBlock.tsx` with `.logic.ts`, `HighlightedCodeLines.tsx`, `MarkdownTable.tsx`, `MessageCopyButton.tsx` and the message footer in `TimelineAssistantRows.tsx` into `packages/web/src/ui/Markdown.tsx` and the timeline. For highlighting use `shiki` with the JavaScript regex engine and a small set of lazily loaded languages (ts, tsx, js, json, bash, md, yaml, css, html, diff, py); fall back to plain text while it loads or for unknown languages. Use themes that fit Variant D in both colour schemes. Add the licence notices that `pnpm desktop:check` requires.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Code blocks highlight with a language label, copy and wrap; tables match the reference style; finished agent messages show copy and time; streaming messages stay readable while highlighting loads.
- [ ] Unit-test fallback, copy and wrap; bundle size impact recorded in Comments.
- [ ] Playwright covers the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390 px; check keyboard access, long content and no page overflow, and save screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md).
- [ ] Before merge, the coordinator replays the same reference transcript through the reference dev replay agent and through Stintwork (same content in both), captures the scenes named above at 1440 en light and 390 zh-CN dark, compares them side by side and records the result and any deliberate difference in Comments. Scenes: showcase final message.

## Comments
- 2026-12-03 · Codex: Added lazy Shiki highlighting with the JavaScript regex engine, light/dark themes, plain streaming and unsupported-language fallbacks, code copy and wrap controls, horizontal-rule tables with copy, and finished-message copy/time footers. Preserved message event timestamps when folding both live and recorded logs and added Shiki/runtime licence notices. Adapted `apps/web/src/components/chat/MarkdownCodeBlock.tsx`, `MarkdownCodeBlock.logic.ts`, `HighlightedCodeLines.tsx`, `MarkdownTable.tsx`, `MessageCopyButton.tsx`, and `TimelineAssistantRows.tsx` at `f98130d9b5518d36d789b0c718ba7e96a55c4397`. Vite main JavaScript chunk: 1,258,516 bytes before, 1,262,369 bytes after (+3,853 bytes); highlighter, languages and themes load in separate chunks. Checks: web unit suite (1,231 passed), core unit suite (1,036 passed), typecheck, lint, format:check, Vite build, and Playwright list (861 tests) passed. Browser execution and coordinator same-transcript comparison remain before merge. `desktop:check` was not run because no packaged desktop app is present.

**Coordinator, 2026-12-03 — same-transcript comparison, merged:** I played the reference `showcase` transcript at 1440 en light and 390 zh-CN dark.

What now matches the reference:
- The `ts` fence has a language label, wrap and copy buttons, and Shiki colours in both schemes; I checked this at 2x.
- Tables use horizontal rules with a quiet header and a copy-table action.
- The finished message has a copy and time footer.

I installed `shiki@4.6.0` (from registry.npmjs.org, published 2026-11-02). Inline-code padding leaked into `pre > code` and indented the first line, so I scoped the inline chip styles to `:not(pre)>code`. Highlighting loads in separate chunks; the main chunk grew by about 4 KB.

Checks outside the sandbox:
- Browser suite: 858/861. The `appearance` and `motion-board` failures were load flakes; those specs pass alone (8/8).
- Web units, typecheck, lint and format pass.
- `desktop:check` runs after merge in the M22 worktree, which has Electron.
