# 23 — Render agent messages like the reference

Status: ready-for-agent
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
