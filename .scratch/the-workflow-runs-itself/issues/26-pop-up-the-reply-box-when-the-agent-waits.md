# 26 — Say the agent is waiting for you, not that the stage is done

Status: resolved
Blocked by: 14, 21

## What to build

In the maintainer's second walkthrough (`conversation-timeline`, Tickets stage, 2026-12-17), the agent proposed a breakdown into 10 tickets, asked "请确认这个拆分粒度和依赖关系是否合适？" and ended its turn with "目前只完成了拆分设计，尚未写入工单文件". No ticket files existed. The footer still said:

> 工单已完成，等待你批准
> 尚未满足阶段要求。
> 批准并开始实现 · Codex

The headline claims the stage is done, and the only prominent action is to approve. What the developer actually had to do was reply to the agent. The maintainer read it as stuck. The second line was also cut off at the bottom of the banner at 1440 × 900, and it does not say which requirement is missing, although ticket 14 lists unmet conditions elsewhere.

## Acceptance criteria

- [x] When a conversational stint is waiting for the developer and the stage's requirements are not met, the reply box pops up in the dock above the composer, the way a question does (ticket 21), instead of a gate banner. The maintainer found a banner plus the ordinary composer too easy to miss and asked for the reply box to pop up. The dock shows:
  - a heading saying the agent is waiting for a reply ("Codex 在等你回复" / "Codex is waiting for your reply");
  - what is missing in plain words (for the Tickets stage with no tickets: "还没有工单文件" / "No tickets yet");
  - the agent's question, quoted from the last paragraph of its final message, with a link that jumps to the full message;
  - a multi-line reply field with focus and a primary Send button.

  Sending posts the reply exactly as the composer does, and the dock closes. The ordinary composer below stays usable. The dock does not say the stage is done. Approve is not a primary button here; it stays reachable as a secondary action under More, with the existing unmet-requirement flow from ticket 14.
- [x] When the requirements are met, today's "{stage} 已完成，等待你批准" banner and primary approve button stay as they are.
- [x] The banner never clips its own text: every line is visible at 1440 × 900, 1024, 768 and 390 px, in en and zh-CN.
- [x] Unit tests cover the waiting-with-unmet-requirements and the requirements-met states for a document stage (Spec, Tickets) and a code stage. Browser specs cover both states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and assertLayout. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

- 2026-12-17 — Codex: Investigated the request queue, gate conditions and composer reply flow; implementation and validation remain outstanding. Gate readiness includes the running stint, so use its individual conditions to distinguish unmet stage requirements. No acceptance criteria have been verified.
- 2026-12-17 — Codex: Implemented the waiting reply request, reply panel, secondary approval route and browser spec. Queue, reply panel and composer focused tests passed (34 tests). The parallel full web run reported timeouts under load and was stopped; its single-worker retry was also stopped after stalling. Browser execution, screenshots and coordinator review remain pending, so the browser-dependent criteria are not yet checked off.
- 2026-12-17 — Codex: Web typecheck passed; the build passed before the final small retry and queue adjustments. Lint passed with 14 warnings and 9 infos; changed files were formatted. The excerpt strips common inline Markdown but nested formatting needs a Markdown parser.
- 2026-12-17 — Codex: Replaced the separate reply field with an attached waiting banner and the existing composer. The coordinator reported 24 browser cases passed for the earlier design; the updated browser spec requires a new coordinator run and visual review.
- 2026-12-17 — Claude: the reply prompt sits on the composer instead of carrying its own text box, so the footer has one input; the quoted question is body size. Checked outside the sandbox: web unit tests 1,542 pass; browser `reply-dock`, `request-dock`, `close-stage`, `conversation-gate`, `review-gate-blockers`, `conversation-reply` and `questions` 278 pass; lint at 14 warnings, 9 infos. Screenshots reviewed in zh-CN and en at 1440 and 390, light and dark.
