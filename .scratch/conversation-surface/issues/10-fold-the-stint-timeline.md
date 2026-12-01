# 10 — Fold the stint timeline the way the reference does

Status: ready-for-agent
Blocked by: none

## What to build

Replace the segment renderer in `packages/web/src/work-item/Conversation.tsx` and `packages/web/src/StintStream.tsx` with a timeline row model. Port `deriveMessagesTimelineRows` and its `message`, `work`, `work-toggle`, `work-live`, `thinking`, `working`, `turn-fold`, `attempt-fold` and `worktree-setup` row behaviour from the pinned reference's `apps/web/src/components/chat/MessagesTimeline.logic.ts` and rendering from `apps/web/src/components/chat/MessagesTimeline.tsx`. Adapt `summarizeToolGroup`, `toolGroupAction`, `resolveWorkEntryToolPresentation` and `liveThoughtLine` from `packages/client-runtime/src/work-log/presentation.ts`. Port the latest-row and follow behaviour in `apps/web/src/components/ChatView.tsx` and its timeline controls. Map the reference model to Stintwork's live and replay events. [Spec](../spec.md#implementation-decisions)

Use Variant D tokens and Stintwork's vocabulary (work item, stint, stage and gate). Do not use the reference's name, copy or assets in the product. Add the headers required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md) to adapted files. The reference is pinned at `f98130d9b5518d36d789b0c718ba7e96a55c4397`.

## Acceptance criteria

- [ ] One conversation scroll container opens at the latest row, follows new output while at the end, respects scrolling up, and offers a keyboard-accessible jump to latest. Only code, output and diff blocks may have nested scrolling. Keep the right panel, review and existing actions reachable.
- [ ] Developer messages are right-aligned bubbles, with queued delivery identified; agent messages are the main text. Fold work between messages into expandable tool-group summaries such as “Ran 3 commands · edited 2 files”. Each finished agent turn folds under “Worked for {duration}” with its final message visible; a live turn has one current-activity line. Preserve readable plans and detail on expansion, including updates arriving after a message.
- [ ] Usage, session info, available commands, conversation state and delivery receipts produce no rows. Collapse agent source, version, workflow write and dependency install into one expandable preparation row such as “Codex ready · 14 s”.
- [ ] A stint boundary is a slim stage · agent · time · status divider; a compact handoff card closes a stint that reached the agent, retaining checkpoint and missing-evidence visibility. A failed or cancelled preparation that never reached the agent is one muted expandable row with a localized reason and no handoff or checkpoint cards. In `packages/server/src/stints.ts`, give “Start connection closed during preparation.” and similar preparation failures message codes, including replay of older records.
- [ ] Unit-test row derivation for live and replay, folding, telemetry, late updates and both preparation outcomes. Through public server actions test coded preparation failures and their persisted/replayed reasons; retain existing action contracts.
- [ ] Add Playwright specs at 1440, 1024, 768 and 390 px in en and zh-CN. Generate a real-sized browser fixture in test code, not from the private log: thousands of events with the `c72f9cb9` mix (message deltas, tool calls and updates, thoughts, telemetry, edits, conversation state, replies and permission), preceded by a failed preparation attempt. Exercise this ticket's behaviour against it.
