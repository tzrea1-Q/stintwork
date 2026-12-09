# 35 — Keep agent plan wording out of the approval

Status: resolved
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

- [x] Unit tests cover the pending card and the answered step row in Clarify and Implement, in en and zh-CN; the agent's wording appears only inside the disclosure.
- [x] Browser specs are updated.

## Comments

### 2026-12-03 — Codex

The pending plan card now uses stage-specific wording and puts protocol wording in a disclosure; accepted timeline records use stage-specific labels. Focused web unit checks passed. Coverage for both locales, decline/failure paths, and browser acceptance remains to be completed; the accepted-plan record still needs an explicit agent-wording disclosure.

### 2026-12-03 — Codex (continued)

Added an Agent’s wording disclosure to both the pending plan card and answered plan record, with the original title and options behind it. Added bilingual Clarify/Implement unit coverage and updated `questions.spec.ts`. Browser checks remain for the coordinator.

### 2026-12-04 — Coordinator

Verified outside the sandbox. After the final fixes, the full browser suite passed 897 of 899. The two failures were the known motion specs, which pass when run alone. The affected specs then passed 92/92.

I rendered the second walkthrough stint (`4ea1493f…`) read-only in an isolated copy; the screenshots are `cmp/walk37` in the coordinator scratchpad. On it:
- Only the turn's final message shows copy and time.
- Rows are 24 px with a 28 px pitch, and conversation text is 14 px with a 22.75 px line height. These match the live reference measured on the showcase replay: rows 14 px / about 23 px with a 28 px pitch, paragraphs 14 px / 22.75 px, timestamps 12 px / 16 px.
- The plan step reads "已批准：按计划写入文档".

The close-card diff and preview and the unresolved confirmation are covered by the browser specs. The developer will recheck them on the rebuilt app.
