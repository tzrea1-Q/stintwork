# 10 — Verify the nine-stint conversation and maintainer walkthrough

Status: resolved
Blocked by: 03, 08, 09

## What to build

Make the [exit walkthrough](../spec.md#exit-walkthrough) repeatable on one integrated revision. Use the same long readingtime-shaped Feature for both languages. Record the revision, actual results, screenshot locations, both measurements and the separate maintainer verdict in this ticket's Comments. [Decision 0038](../../../docs/adr/0038-the-work-item-conversation-is-a-timeline-of-stages.md)

## Acceptance criteria

- [x] Exercise all nine inspectable stints with substantial briefs, exchanges, work steps, handoffs, system events, repeated finding references, raw reports and failed check output. Clarify, Spec and Tickets each have one stint; Implement has two and shows 2/2 tickets resolved. These four passed stages each occupy one row by default.
- [x] Review opens expanded with four stints on two cards: initial review, automatic fix, checks and failed re-review on the first; independent review on the second. Check that a finding can be traced without repeating it or borrowing later check evidence.
- [x] At 1440 CSS px viewport width, wait for fonts and conversation layout to settle with default folds untouched. Subtract the conversation content's start from the top edge of the first Review stage heading in the same scroll coordinates, excluding app chrome. Confirm the distance is unchanged by scrolling. Record `en` and `zh-CN` separately; **each must be ≤ 2,500 CSS px**.
- [x] Run the Playwright conversation and Review round suites in both languages at 1440, 1024, 768 and 390 CSS px, with both colour schemes at 1440 and 390. Retain screenshots. Verify one-line events down to 360 px, visible warnings, reachable details and composer, keyboard navigation and no horizontal page overflow.
- [x] Switch language with live and old events present. Check all Stintwork text across the conversation, Needs you, Review, checks, recovery and Ship, including dialogs, errors, tooltips, accessible names and announcements. Verify unknown events disclose originals and that messages, project content, instructions, commands and external output are unchanged, with no history writes or instruction resends.
- [x] The maintainer expands a passed stage, traces a finding to its fix, distinguishes the failed re-review from the independent review, inspects a failed check and identifies outstanding decisions above the composer. Record acceptance or specific failures separately. Neither screenshots nor passing measurements substitute for explicit maintainer acceptance; exit requires both distances to pass and the maintainer to accept.

## Comments

### 2026-12-19 · Integrated walkthrough at `ef89841d9a390e4711b6a631522565fe0b57c01c`

The same synthetic readingtime Feature supplies both languages through the project snapshot, WebSocket and stint replay routes. Each of the nine stints has a brief, an exchange, 24 commands and a handoff. Four passed stages each take one row. Implement shows 2/2 resolved. Review opens with three stints on the first card and one on the second.

Finding #1 about empty articles appears once. The automatic fix refers to #1 and its re-review has an unreadable report. The independent review raises #2 about punctuation. The original check shows an empty-article timeout and unavailable full output. The rerun of the same command on the same commit has a different execution ID and shows the punctuation failure with its own full output. The outstanding decisions concern #2 and the failed check.

At 1440 × 900 CSS px, after fonts were ready and layout settled, the test subtracted the content wrapper's top from the first Review heading's top in the same frame. Default folds stayed untouched. The initial scroll offset was 1,920 px and the second was zero in both schemes.

| Language | Initial distance | After scrolling to the top | Limit |
| --- | ---: | ---: | ---: |
| en | 180 px | 180 px | ≤ 2,500 px |
| zh-CN | 180 px | 180 px | ≤ 2,500 px |

To repeat from the repo root, run `pnpm --filter @stintwork/web... build` and `pnpm --dir packages/web exec playwright test e2e/conversation-walkthrough.spec.ts`. For the interactive walkthrough, use `--debug -g "zh-CN 1440 light"` or `--debug -g "en 1440 light"` and pause after the first measurement. The fixture has no live agent or real project writes.

### Verification

- Screenshot review exposed an abbreviated Clarify label at desktop width. The built-in stage names now fit, with a browser assertion for clipping. The entry tests now expect a single read-only gate preview across inspection.
- The web dependency build passed with Vite warnings about directives, source maps and bundle size. All 574 focused Vitest cases across 18 web files passed. Workspace typecheck and lint passed (14 warnings, 8 infos). Biome format and lint passed on the five changed web files.
- Chrome Playwright passed 447 cases in 20 focused files, including all conversation specs and Review rounds. Another 56 cases passed under a dark browser preference for the conversation tests without explicit theme variants at 1440 and 390. The walkthrough covered en and zh-CN at 1440, 1024, 768, 390 and 360 CSS px with both schemes at 1440 and 390. Enter and Space revealed the evidence and retained focus. Warnings and one-line events remained readable through 360 px, with the requests and composer in reach and no horizontal page overflow.
- Switching from en to zh-CN with recorded and live WebSocket events preserved both sides of the exchange, the title and the brief. Unknown events disclosed their originals. The switch recorded one language preference and no stint or work item writes. Catalog and focused behaviour checks covered Needs you, Review, checks, recovery and Ship, including dialogs, errors, tooltips, accessible names, announcements, commands and external output. No real publication or merge was attempted.
- Screenshots and measurements are local under `packages/web/coverage/e2e/ct10-final/conversation-walkthrough-*/` (`folded.png`, `implement.png`, `finding-fix.png`, `re-review.png`, `rerun.png`, `review-distance.json`). Other browser evidence is under `ct10-final/` and `ct10-dark/` in the same coverage tree. Checked representative English and Chinese screenshots at 1440, 390 and 360. Build output and browser artifacts are uncommitted. The full suite was not run.
- All 44 focused core cases for work items and tickets passed, including repository parsing and dependency order. `git diff --check` passed.

### Maintainer verdict

Pending. The read-only walkthrough was offered for maintainer review. No explicit acceptance or specific failures have been received. The exit remains open.

### 2026-12-20 · Maintainer acceptance

The maintainer explicitly accepted the nine-stint walkthrough at `ef89841` (“验收通过”). Both 1440 px measurements passed at 180 CSS px. This completes the exit criteria.

After the status update, all 44 focused core tests for work items and tickets passed, including repository parsing and dependency order. `git diff --check` passed.

### 2026-12-20 · Review fixes on top of `bd4e081`

Addressed findings 1–8 from review `3924bec3-f651-4053-af75-8569107a330a`. Cleanup retry stays available during Review and fixes, including when required stage output is missing. A handoff outside the gate and a reply with uncertain delivery appear above the composer. History stays read-only. Interrupted report corrections retain the received fragments. Recovery timeouts and memory save errors follow the current language. The timeline and gate use the same finding severity mapping.

- 846 focused web Vitest tests passed across 35 files. The two final edited test files passed again (126 tests). 34 focused server tests passed for handoffs, findings, cleanup retries and recovered replies.
- 182 Chrome Playwright tests passed in eight focused suites using fixture snapshots and replay. The nine-stint walkthrough passed in English and Simplified Chinese at 1440, 1024, 768, 390 and 360 CSS px. At 1440 px, the distance to Review before and after scrolling was **180 / 180 CSS px in en** and **180 / 180 CSS px in zh-CN**, in both light and dark themes. Screenshots and measurements are under `packages/web/coverage/e2e/ct-review-fixes/`. Inspected recovery and handoff screenshots at 1440 and 390 in both languages.
- Web and dependency builds passed with Vite warnings about directives, source maps and chunk size. Workspace typecheck and lint passed (14 warnings, 8 infos). Changed web files passed Biome formatting and lint. The full suite was not run. The maintainer verdict above applies to the recorded walkthrough at `ef89841`.
- After this comment was added, all 44 core work item and ticket tests passed, including repository parsing and dependency order. `git diff --check` passed. Changed-file lint reported one existing redundant fragment in `StintStream.tsx`.
