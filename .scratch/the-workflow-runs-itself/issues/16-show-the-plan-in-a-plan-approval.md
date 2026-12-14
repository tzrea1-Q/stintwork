# 16 — Show the plan in a plan approval

Status: ready-for-agent
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), Codex asked to switch out of plan mode with the permission request "Implement this plan?". The plan's Markdown is in the request's `rawInput.plan`, but the conversation's agent-original disclosure shows only the title and the raw option names ("Yes, implement this plan", "No, and tell Codex what to do differently").

## Acceptance criteria

- [ ] A permission request that carries a plan shows the plan rendered as Markdown, with the approve and decline actions under it, in the developer's language. The disclosure still shows the agent's original request.
- [ ] Declining asks for what to change and sends it to the agent, as the agent's decline option expects.
- [ ] Fixtures from a real Codex plan request and from Claude's plan mode (if it uses a different shape) cover both. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
