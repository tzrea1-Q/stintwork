# 16 — Show the plan in a plan approval

Status: resolved
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), Codex asked to switch out of plan mode with the permission request "Implement this plan?". The plan's Markdown is in the request's `rawInput.plan`, but the conversation's agent-original disclosure shows only the title and the raw option names ("Yes, implement this plan", "No, and tell Codex what to do differently").

## Acceptance criteria

- [x] A permission request that carries a plan shows the plan rendered as Markdown, with the approve and decline actions under it, in the developer's language. The disclosure still shows the agent's original request.
- [x] Declining asks for what to change and sends it to the agent, as the agent's decline option expects.
- [x] Fixtures from a real Codex plan request and from Claude's plan mode (if it uses a different shape) cover both. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-14 — Claude: Implemented by Codex (`3ddded1`) and verified outside the sandbox.
- A permission request with a string `rawInput.plan` (Codex `switch_mode` and Claude `ExitPlanMode`) shows the plan as Markdown in its own scroll area, then localized actions. Approve picks the agent's allow option for the stint's permission level (Ask → manual edits, Edit freely → accept edits, Autonomous → auto, then bypass); Claude's other allow options are under More, and clear-context options are never primary. Revise sends the agent's reject option, identified by kind rather than by id, then the developer's text as a reply.
- The request stack above the composer is one scroll area ending at the composer, so nothing renders beneath it; the agent-original disclosure is collapsed.
- Checks: plan server cases in `stints.test.ts` (6, including an agent-specific reject id that first failed), plan-permission and request unit tests, `approvals.spec.ts` and `questions.spec.ts` (131). Screenshots reviewed at 1440 and 390 px in zh-CN; two rounds of layout fixes (clipped plan, then composer overlap at 1440x600) before commit.
