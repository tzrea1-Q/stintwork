# 14 — Show live progress

Status: resolved
Blocked by: none

## What to build

Adapt `apps/web/src/components/chat/TimelineWorkGroupRows.tsx` (`ThinkingTimelineRow`, `LiveActivityRow`, `LiveActivityContent`, `ActivityShimmerOverlay`), `MessagesTimeline.tsx` (`WorkingTimelineRow`), `AgentElapsed.tsx`, `apps/web/src/lib/tickTextContent.ts`, `ThreadStatusLine.tsx` and `TimelineToolActivityIcon.tsx` (`ToolActivityIconView`). Wire these to Stintwork's live timeline and composer; remove the plain streaming paragraph in `packages/web/src/StintStream.tsx`.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] Show a thinking row and live activity with its tool icon and shimmer, an updating elapsed working row and a status line above the composer. Live activity remains visible without opening a disclosure; state changes and late events do not duplicate rows. Remove the null working row and plain streaming paragraph.
- [ ] Unit-test live state, tool changes, elapsed updates and transition to replay. Respect the motion tokens, visibility, reduced-motion and viewer settings in ADR 0022/0023; coordinator reviews motion at normal speed and 10% speed.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments


**Codex, 2026-12-02:** Added visible live thought and tool activity, an expandable activity row with visibility-gated shimmer, a ticking working duration, and a composer-area status line. Pending permissions stop the live indicator; finished and replayed stints have no live rows. Added localized copy, motion-token and visibility coverage, and a large-fixture Playwright spec covering the requested widths, languages and endpoint colour schemes. The ticket status is unchanged.

Reference adapted at `f98130d9b5518d36d789b0c718ba7e96a55c4397`: `apps/web/src/components/chat/TimelineWorkGroupRows.tsx`, `MessagesTimeline.tsx`, `MessagesTimeline.logic.ts`, `WorkLog.tsx`, `TimelineRowParts.tsx`, `TimelineToolActivityIcon.tsx`, `AgentElapsed.tsx`, `ThreadStatusLine.tsx`, `apps/web/src/lib/visibleAnimation.ts`, `apps/web/src/lib/tickTextContent.ts`, and `apps/web/src/index.css`.

Checks: requested web Vitest run passed (110 files, 1,127 tests); workspace typecheck passed; lint passed (14 existing warnings and 8 infos); format:check and `git diff --check` passed; Playwright `test --list` from `packages/web` collected 736 tests in 28 files. The sandbox cannot launch browsers or bind ports, so browser execution and screenshots were not run. The coordinator must run the browser spec and inspect normal and 10% motion, and capture and compare the corresponding reference replay scene side by side before merge; no visual comparison is claimed here. No commit was made.

**Codex, 2026-12-02 — coordinator review follow-up:** Corrected decorative shimmer clipping checks and full-text titles, removed the composer status line and working hint (superseding the preceding comment), retained actual turn-start and delivered-reply times, and adapted `liveWorkEntryLabel` from `apps/web/src/components/chat/MessagesTimeline.logic.ts` at the pinned revision. Agent tool normalization now preserves command and file-path input for those labels. The web suite passed (110 files, 1,129 tests); focused core/agent tests passed (49); typecheck, lint (14 existing warnings, 8 infos), format:check and `git diff --check` passed. All 12 Playwright cases collect; browser execution remains unavailable in this sandbox and must be rerun outside it. Status is unchanged; no commit was made.

**Codex, 2026-12-02:** Adapted `AgentElapsed.tsx` at the pinned revision for the live working timer; boundary tests in both languages and the web suite (1,133 tests), typecheck, lint and format:check passed; fold duration formatting is unchanged.

**Codex, 2026-12-02:** Moved the working row after the active turn's delivered reply or preparation, kept live activity at the end, and added row-order and Playwright assertions; web tests (1,135), typecheck, lint and format:check passed, while the 12 collected browser cases require execution outside the sandbox.

**Coordinator, 2026-12-02 — side-by-side check, merged:** Reference: the pinned checkout running locally with its dev replay agent, scenes `showcase` (live turn), `todo-list` and `command-output` (finished turns). Stintwork: `e2e/live-progress.spec.ts` with the large timeline fixture.
- **Matches the reference:** "Working for 1s" is the first row of the active turn, right after the developer's reply, in muted text with a divider below it. Live activity sits at the end with its tool icon and shimmer ("Reading README"). The timer counts in whole seconds.
- **Fixed during review:**
  - The live-activity overlay failed the layout check.
  - "The agent is working" appeared twice, as a status line and as a hint. The reference uses `ThreadStatusLine` only for states that carry an action.
  - The timer counted from the stint start ("888 h 28 s") and in milliseconds ("1 毫秒").
  - The working row sat at the bottom of the turn.
- **Left to other tickets:**
  - Ticket 15: the reference lists each step of the live turn flat; ours still folds them into summary toggles.
  - Ticket 16: Stop stint still sits in the segment header.
- **Checks:** 12/12 Playwright cases (1440/1024/768/390, en and zh-CN, both schemes at 1440 and 390). Web unit suite passed 1,135 tests (Codex).
