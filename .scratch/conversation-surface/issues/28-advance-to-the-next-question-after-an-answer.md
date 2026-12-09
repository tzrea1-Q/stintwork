# 28 — Advance to the next question after an answer

Status: resolved
Blocked by: none

## What to build

The developer reported this during the M22 walkthrough on 2026-12-03. In the question panel above the composer, choosing an answer does not move on to the next question. The developer has to press the next arrow for every question.

In the reference, `apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx` and `usePendingThreadRequests.ts` (`onAdvanceActivePendingUserInput`) work like this:
- Choosing an option on a single-select question records it immediately and shows it selected. After 200 ms the panel advances to the next question.
- On the last question, the same advance sends all answers, but only when every required answer is valid (`isLastQuestion` with resolved answers).
- Multi-select questions, the "Other" free-text answer and text inputs never auto-advance.
- The timer is cleared when the question changes, the panel is disabled or the panel unmounts. A second choice within 200 ms restarts it, and the latest choice wins.
- Arrow-key movement inside a radio group selects without advancing. Only a pointer click, Space or Enter on an option, or a digit shortcut advances.

Adapt this behaviour to `packages/web/src/work-item/requests/QuestionPanel.tsx`. The existing digit shortcuts must advance the same way. The previous-question control and ←/→ keep working. Going back to an answered question and choosing again advances again. Form questions with validation errors never send.

## Acceptance criteria

- [x] Unit tests cover:
  - a single-select click advancing after 200 ms;
  - the last question sending once with all answers;
  - multi-select, Other and text inputs not advancing;
  - arrow keys in the radio group not advancing;
  - the timer being cleared on unmount or disable;
  - a re-choice within 200 ms.
- [x] A browser spec answers a three-question prompt by clicking one option per question and observes that the agent receives the answers once.
- [x] The coordinator compares this with the reference replay `question` scenario and records the result in Comments.

## Comments

### 2026-12-03 — Codex

Adapted the delayed single-choice progression from `apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx` and the final-answer handling in `apps/web/src/components/chat/usePendingThreadRequests.ts` at reference revision f98130d9. Click, Space, Enter and digit selection advance after 200 ms; radio arrow movement, multi-select, Other and text input do not. Pending timers are cancelled on navigation, submission, request changes and unmount. The existing server form validator is shared with the web so invalid earlier answers cannot be sent by automatic advancement.

The web unit suite passed 1,239 tests; the server question-validation tests passed four. Repository typecheck, lint and format:check passed. `playwright test --list` passed and includes the updated `packages/web/e2e/questions.spec.ts`, which adds a three-question fake-agent delivery case. Browser execution and reference replay comparison remain for the coordinator outside the sandbox.

### 2026-12-03 — Coordinator

Verified outside the sandbox. The new browser case starts a real project server inside the Playwright worker. It takes 18 s alone and timed out at 30 s when run beside `conversation-reply.spec.ts`, so I marked it `test.slow()`. After that, `questions.spec.ts` with `conversation-reply.spec.ts` passed 50/50 twice.

Results:
- Web unit suite: 1,239/1,239.
- Node project: 1,602/1,603. The adapter-cache Claude case failed under load and passes when run alone.
- `stint-questions` and `question-answers` server tests pass.
- Typecheck, format and lint pass, with lint at its baseline of 14 warnings.

Reference comparison: the reference `question` scenario (`acp_elicitation`) asks one required single-select question. In the reference source, a click submits it after 200 ms because it is the last question. With the same replay in Stintwork, one click on the first option closed the panel 418 ms later, the answer reached the agent and the turn finished. Screenshots: `cmp/q28-before.png` and `cmp/q28-after.png` in the coordinator scratchpad. No differences remain. The three-question path is covered by the browser case above, because the reference has no multi-question replay.
