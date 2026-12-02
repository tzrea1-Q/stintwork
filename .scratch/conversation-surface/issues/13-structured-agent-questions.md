# 13 — Probe and support structured agent questions

Status: ready-for-agent
Blocked by: none

## What to build

Extend `spikes/acp-probe/` to test real bundled Codex and Claude form elicitation, including the modes in which each can send it; record versions, setup, observations and limits in `docs/research/`. Codex outside Plan collaboration mode is unverified. Advertise `elicitation.form` in `packages/agents/src/index.ts`; persist and replay question and answer events. Adapt `apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx` (`ComposerPendingUserInputPanel`) and `apps/web/src/pendingUserInput.ts` (`derivePendingUserInputProgress`) to the request area and order questions with permissions. Question-asking stage briefs ask agents for options and a marked recommendation.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] First extend and run the probe against real Codex and Claude in applicable modes; record whether each actually sends form elicitations, including failures and untested modes, in dated research. Do not infer Codex behaviour from adapter source.
- [ ] Render single- and multi-select options, Other with a custom answer, number-key shortcuts and multi-question progress. Submit the exact answers once to the live ACP request; preserve question and answer in stint history and replay. A pending question after restart is expired and cannot be answered unless renewed, like permission recovery. Keep question and permission ordering and selection stable.
- [ ] Unit-test forms, shortcuts, queue ordering, answer serialization and expired/renewed recovery. Public server tests with a fake ACP agent cover capability negotiation, request, response, log replay, restart and duplicate submissions. Verify briefs ask for options and identify a recommendation without preselecting an answer.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments

