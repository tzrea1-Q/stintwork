# 35 — Keep agent plan wording out of the approval

Status: ready-for-agent
Blocked by: 30

## What to build

The developer reported this in the second M22 walkthrough on 2026-12-03. Ticket 30 made the plan approval stage-aware, but the card still shows the agent's raw protocol text as two lines:

```
等待你批准权限请求
Implement this plan?
Yes, implement this plan
澄清：智能体将写入文档，不会实现或合并代码。
```

"Implement this plan? / Yes, implement this plan" is unclear, and it contradicts the line below it.

For plan approvals, which are a permission whose options exit plan mode:
- Title the request with Stintwork's own words, for example "按计划写入文档？" in document stages and "按计划开始实施？" in Implement, followed by the one-line explanation.
- Do not show the agent's question or option labels in the card. Keep them behind a small "智能体原文" / "Agent's wording" disclosure, for transparency.
- The step row that records the answered permission uses the same Stintwork wording ("已批准：按计划写入文档"), not "Implement this plan? · Yes, implement this plan".

## Acceptance criteria

- [ ] Unit tests cover the pending card and the answered step row in Clarify and Implement, in en and zh-CN; the agent's wording appears only inside the disclosure.
- [ ] Browser specs are updated.

## Comments
