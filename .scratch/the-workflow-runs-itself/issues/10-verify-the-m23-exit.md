# 10 — Verify the M23 exit

Status: ready-for-agent
Blocked by: 09

## What to build

On the integrated revision, exercise the [M23 exit walkthrough](../spec.md#m23-exit-walkthrough): first the coordinator with a signed-in real agent in a scratch project, then the maintainer. The M20 baseline is 55 measured actions only through the first resolved ticket; its through-merge number is an estimate. Record evidence and actual checks in this ticket's Comments, not as an assumed pass.

## Acceptance criteria

- [ ] The coordinator creates a Feature and starts Clarify, answers its questions, approves its gates, observes the ordered ticket stints and any applicable fix/re-review, and explicitly merges locally. Record project, work item, revision, agent settings, stint IDs, checkpoint and approval commits, findings, checks, merge commit, failures and recovery.
- [ ] Count every click, keypress, typed submission and dialog choice from creation through first resolved ticket, including navigation, permissions, memory decisions and recovery, and compare with M20's 55. Separately count through local merge and identify actions beyond one per gate plus Clarify answers; do not present M20's estimated 100–150 as a measured merge baseline.
- [ ] After the coordinator's walkthrough, the maintainer repeats it and records acceptance or specific failures with the same evidence and counts. Never substitute fake ACP or a scripted run for either real-agent walkthrough.
- [ ] Run the relevant repeatable public-action and browser suites on the same revision and record actual results. The coordinator reviews changed surfaces in a real browser at 1440 and 390 px in en and zh-CN, with screenshots, as required by the [frontend guide](../../../docs/agents/frontend.md).

## Comments

### 2026-12-09 — Claude: walkthrough attempt 1 (does not count) and fix

Scratch project `textstat` (setup commit `b1dbd60`), signed-in Codex 0.174.0 (adapter 2.1.1), Edit freely, revision `129b685`, driven in headless Chromium at 1440×900 one action at a time.
- Actions 1–5: New work item, type the title "Count sentences", click Intent, type the intent, then **Create and start Clarify with Codex**. The item `count-sentences` was created (`fc46a1a`) and its conversation opened at once.
- The start intent failed with `agent-not-prepared` (fresh agent cache). The banner's Retry failed the same way every time (action 6): a dead end, because automatic starts refuse to prepare. The only way on was the manual start: Start Clarify stint, Start in Brief preview, Prepare and start (actions 7–9).
- Preparation then failed because the agent cache I passed (`STINTWORK_AGENT_CACHE`) was a non-empty directory not owned by Stintwork. That is a coordinator setup error, so this attempt does not count.

Fix (Codex, verified outside the sandbox):
- Create and start now prepares the agent when the source needs no confirmation.
- For `agent-not-prepared`, the banner action is **Prepare and start**. It shows the existing preparation details (source, adapter, download note) and, once the developer confirms, prepares and starts under the same intent: exactly once, and a concurrent request gets `intent-not-retryable`.
- Automatic starts after approval or between tickets still never prepare on their own.
- Checks: 213 server tests (creation, next-start, sequence, Review, GitHub lifecycle) and 1,433 web unit tests pass. `create-and-start.spec.ts` and `next-start.spec.ts` pass (37 cases), including the new keyboard-only Prepare and start case at all widths, both languages and both schemes. Typecheck, lint (14 warnings) and format:check pass.
