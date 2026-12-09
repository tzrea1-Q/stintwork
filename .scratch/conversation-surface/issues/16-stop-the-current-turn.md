# 16 — Stop interrupts the current turn

Status: resolved
Blocked by: none

## What to build

Adapt `apps/web/src/components/chat/ComposerPrimaryActions.tsx` (`ComposerPrimaryActions`, `CollapsedComposerStopAction` and Stop phases) to `packages/web/src/work-item/Composer.tsx`. Remove `StopStint` from the segment header in `Conversation.tsx`; retain a less prominent end-without-approving action for abandoning a stint.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] While the agent works, the composer's Send becomes Stop. It sends ACP `session/cancel` for the current prompt turn, shows pending and landed states and handles timeout or failure with a retry. The stint stays open and waits for the developer; no handoff, checkpoint or gate approval occurs. The next reply reaches the same session. Define and display what happens to already queued replies; never silently lose or duplicate them.
- [ ] Ending without approving still ends with `stopped` and preserves handoff and checkpoint handling. Unit-test button state and duplicate clicks. Public server tests cover cancel, races with turn completion, failures, queued replies, subsequent reply and the separate stopped path.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments


**Codex, 2026-12-02:** Partial implementation only: added an ACP launcher operation that interrupts a conversational work prompt, waits for the cancellation and prompt to settle before starting another turn, and keeps the session open. A fake-agent test covers repeated calls and the next reply in the same session. The public action, durable interrupt/recovery and queue semantics, composer and overflow actions, localization, remaining tests, and reference visual comparison are still required. Adapted reference files: none (the reference was read but its code has not been ported).

**Codex, 2026-12-02 — continuation:** Implemented conversational turn interruption with a durable request and interrupted marker, recovery to waiting, FIFO queued replies, and idempotency keys for retries. The composer has Stop, pending, retry and landed states; the overflow menu confirms ending without approval. Added bilingual strings, public-action and recovery coverage, component checks, and a 12-case large-timeline Playwright matrix. Closely adapted upstream: `apps/web/src/components/chat/ComposerPrimaryActions.tsx` at `f98130d9b5518d36d789b0c718ba7e96a55c4397` (attributed in `packages/web/src/work-item/Composer.tsx`). `ChatComposer.tsx` was inspected for placement and keyboard behavior but not copied. A pending permission keeps replies queued, so the placeholder describes that actual behavior instead of implying that a reply declines the permission.

Focused verification passed for public interruption, failure/retry, a natural-end race, queued and subsequent same-session replies, restart recovery, agent permission retirement, the composer and confirmation menu. Typecheck and standalone Biome lint passed; Playwright listed 760 cases. Browser execution was blocked by `listen EPERM` on 127.0.0.1:4178, so screenshots and the coordinator's reference comparison remain pending. Repository lint/format wrappers encounter the user's ignored `packages/web/t3-open.mjs` and `t3-replay.mjs`; changed-file formatting passed. The full four-package unit run is in progress; final results follow.

**Codex, 2026-12-02 — verification:** At base `0729d25cfb3d738273f500853b56fb6157a82bb2`, the requested four-package run completed: 3,617 passed, 78 failed, 24 skipped. The final web rerun passed 1,143/1,143; the focused ACP handoff/conversation run passed 45/45, and the interrupt, idempotency, failure, natural-end and recovery checks passed. Of the original failures, 32 report `listen EPERM`, nine adapter-cache tests report inaccessible native process inspection, nine report watcher `EMFILE`, one is the ignored stray-file licence check, two explicitly timed out, and 25 report recovery/launch assertion mismatches. The shipping timeout passed on a one-worker retry. A watcher still reported `EMFILE` alone after the full run. Five representative recovery/launch assertion failures also reproduced on a clean archive of the base commit; the remaining assertion failures have not been independently classified. The full run preceded final web test and layout adjustments, which were covered by the final web rerun. Typecheck passed; standalone Biome lint passed with 14 warnings and nine infos. The full lint and format wrappers remain affected by the two ignored stray files; changed source formatting passed. Playwright lists 760 cases, but execution was blocked by `listen EPERM` on 127.0.0.1:4178. The screenshot matrix and coordinator reference comparison remain to be run outside this sandbox. Status unchanged; no commit.

**Coordinator, 2026-12-02 — side-by-side check, merged:**

- **Reference** (`showcase` replay scene): while the agent works, the send button becomes a round red Stop.
- **Stintwork:** Stop is in the composer with pending, timed-out-and-retry and landed phases. With the composer empty the primary action is Stop. Once the developer types, it is Send, so a reply can still be queued; this was restored in the regression fix `04433c0`. Queued replies show one hint, "Sends after stop". The header Stop is gone, and "End stint without approving" sits in the overflow menu behind a confirmation. While a question or permission waits for the developer, the composer does not offer Stop.
- **Merge:** Codex resolved the `stints.ts` conflict with ticket 13.
- **Checks outside the sandbox:**
  - `stop-turn.spec.ts` 12/12.
  - Questions, requests and live-progress pass together with it.
  - The targeted rerun after the regression fixes passed 85/85.
