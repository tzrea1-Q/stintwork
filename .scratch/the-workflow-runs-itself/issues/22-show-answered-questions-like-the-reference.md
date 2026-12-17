# 22 — Show answered questions like the reference

Status: ready-for-agent
Blocked by: 21

## What to build

In the maintainer's second walkthrough (the `conversation-timeline` work item, 2026-12-17), a Codex question answered from the dock left this line in the conversation:

> 请求输入 · Codex needs your input to continue. · 已回答 · 你 · 按关联过程分两张 (Recommended), 一次处理一项 (Recommended), 到首个审查标题 (Recommended)

The line repeats the adapter's generic English message, labels the request and the answer separately, and lists answers without the questions they answer. The reference shows an answered question as one work row: the questions joined by " · " as the muted heading, the answers joined by " · " after it, and the row expands to each question with its answer below (`apps/web/src/components/chat/TimelineWorkEntryRow.tsx` `QuestionAnswerHistory`, and `packages/client-runtime/src/work-log/userInput.ts` `getQuestionTextPreview` and `getQuestionAnswerPreview`, adapted under ADR 0026).

The Codex adapter sends the question text in `title` and a short header such as "Q1 阶段结果" in `prompt`. It also adds fixed English strings: the request message "Codex needs your input to continue.", a "None of the above" option described as "Provide a different answer in the note field.", and a companion question "Additional answer or note" whose id ends in `_note`. Option labels the agent recommends end in " (Recommended)".

## Acceptance criteria

- [ ] An answered question renders as one row in the reference's form: the question texts as the heading, the answers after it, and an expanded view listing each question with its answer. The adapter's generic request message and the separate "requested" and "answered by you" labels no longer appear. Empty note answers are left out; a note that was filled in shows under its question.
- [ ] A declined, cancelled or expired question keeps the question heading and shows the outcome in place of the answers.
- [ ] The adapter's fixed English strings above are shown in the developer's language in the dock and in the conversation. A trailing " (Recommended)" on an option is shown as a localized "Recommended" mark in the dock and dropped from the answer text in the conversation. The answer sent to the agent is unchanged.
- [ ] Unit tests cover the row text for accept with notes, decline, cancel and expired, using the real event shape from the walkthrough. Browser specs cover the answered row collapsed and expanded at 1440 and 390 px in en and zh-CN, both colour schemes at 1440. Apply the [frontend guide](../../../docs/agents/frontend.md).
