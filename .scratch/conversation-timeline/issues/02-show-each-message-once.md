# 02 — Show each message once and disclose the original stint materials

Status: resolved
Blocked by: none

## What to build

Let the developer read the exchange without scrolling through copies of the brief, handoff or findings report. Use recorded origin and message identity, never wording, to decide what belongs in the exchange. [Stories 6–7](../spec.md#messages-and-events)

## Acceptance criteria

- [x] Show each developer and agent message once in recorded order. Streaming fragments, edits and delivery updates change the corresponding message in place. Keep queued, uncertain and failed delivery distinguishable.
- [x] Keep the original brief, handoff and raw findings report available on demand in their stint, without rendering collection traffic as ordinary replies. Preserve the existing expandable groups of thoughts, commands and edits.
- [x] Compare live updates, reconnect and reopened history with the fake ACP agent. Include two identical genuine replies, an answer containing a handoff heading and a report delivered in fragments. Keep ambiguous older content readable without rewriting logs.
- [x] Switch between English and Simplified Chinese. Localize disclosure names, delivery states, errors and announcements, leaving messages, instructions and original materials verbatim. Switching language sends nothing to the agent.

## Comments

**2026-12-17 · Implement.** ACP message IDs are scoped to a prompt. Consecutive anonymous chunks of the same kind still share a message. The first fragment's recorded phase identifies handoff and findings collection during live updates and replay. Ambiguous older messages stay visible and no logs were rewritten. A partial report and its error share one disclosure.

- Vitest passed 423 focused tests across runs. Core stints and conversation passed 60, agent conversation and stint events passed 22, server conversation and Review findings passed 11, and the ten web files covering the stream, composer, conversation, timeline, snapshots, handoff, findings and language passed 330.
- The fake ACP test compared live WebSocket events, a second connection mid-report and reopened HTTP history. Both identical answers and a genuine answer identical to the handoff survived. The fragmented report produced one collected reply. The sandbox denied a loopback listener and the native watcher timed out during teardown. The case passed with local networking and `CHOKIDAR_USEPOLLING=1`.
- Chrome Playwright passed 169 cases across timeline, conversation, replies, recovery, live progress, queue, Review fix, Ship and walkthrough grouping. The 20 timeline cases passed again on the final build. Intercepted project, live and history routes exercised keyboard focus, exact original text and layout in English and Simplified Chinese at 1440, 1024, 768 and 390px, with light and dark at 1440 and 390px.
- Reviewed the folded and expanded conversation screenshots at 1440 and 390px in both languages. Repeated answers remain separate, the brief and handoff labels fit, and original text wraps without horizontal page overflow. Screenshots remain under `packages/web/coverage/e2e/ct02-browser*` outside the commit. Coordinator review and the maintainer walkthrough are separate.
- Core, agents and web builds, `pnpm typecheck`, core and web typecheck reruns, `pnpm lint` (14 warnings, 9 infos), Biome formatting for changed source files and `git diff --check` passed. No full suite or ticket 10 distance measurement.
