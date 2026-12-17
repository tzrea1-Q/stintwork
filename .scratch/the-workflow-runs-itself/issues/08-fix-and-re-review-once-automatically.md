# 08 — Fix and re-review once automatically

Status: resolved
Blocked by: 05, 07

## What to build

Extend unattended completion from 05 to Review and fix stints and use 07's fix-in-Review path for one automatic round. In `stints.ts`, findings and handoff are collected as the stint ends, so a valid report cannot be the trigger to finish it; `checks.ts` currently starts checks separately and records restart interruptions. Use the durable intent from 03 for each authorized transition and keep developer decisions at the gate. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] A Review or fix turn that ends normally with no queued reply, question, plan or permission finishes unattended and collects its handoff and checkpoint. Review also collects a commit-bound findings report; a missing or invalid report stops at the gate with its reason and Retry. No phrase in a message is treated as completion.
- [x] An initial Review without findings reaches its evidence gate without a fix. With findings and an implementation stage, all open findings go to one fix stint in Review. If its handoff has Unresolved items, stop at the gate and show them; otherwise run configured checks and one re-review against the fix checkpoint. Failed checks and stale evidence remain visible and block approval.
- [x] A re-review ends at the Review gate with findings and evidence. The developer decides findings or explicitly sends another fix; no second automatic round, automatic acceptance, push, PR or merge occurs. An evidence gate without an implementation stage offers finding decisions without a fix.
- [x] Fake ACP public-action tests cover both report outcomes, pending requests, fix Unresolved, checks, one-round limit and a developer-requested further fix. Browser specs cover these conversation states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-09 — Claude: Implemented by Codex in six server slices and two interface slices, and verified outside the sandbox.
- Review stints finish unattended under the same rule as ticket and fix stints: a normal turn end with no queued reply, question, plan or permission. A missing or invalid report stays at the gate, and Start Review retries.
- The initial Review of a stage visit records an automatic fix intent before dispatch. Its cause `automaticFix` binds the Review stint, report commit, report digest and open finding ids, and is rechecked before dispatch and on recovery. No findings, no implementation stage, a re-review or a historical Review start nothing. If the intent cannot be recorded, the Review stays finished with reason `automatic-fix-unrecorded`.
- A fix without Unresolved items records a `reReview` intent, runs configured checks (resuming interrupted checks without rerunning completed ones), then starts one Review. Failed checks stay visible and block approval. A moved checkpoint fails the intent with `checkpoint-moved`: Retry is refused, and a manual Review start supersedes it. A developer send-back after the re-review gets the same checks and re-review.
- The snapshot carries `reviewRound` (phase, automatic, reason, findings). The interface shows one progress line per running phase, gives the reason inside the Review approval banner, labels the automatic fix and the re-review in the conversation with a compact checks row between them, and hides manual Review starts while the round is fixing, checking or re-reviewing.
- Two tests encoded the old behaviour, where a second manual Review started right after findings. They now use a workflow without an implementation stage and keep their assertions.
- Checks: 1,365 server and core tests across the Review, finding, next-start, checks, close-stage, creation, sequence, GitHub and core suites, plus 61 rerun Review tests. All 1,429 web unit tests pass. 97 browser cases pass across `review-round` (12), `review-fix`, `next-start`, `review-close-stage` and `create-and-start`. Typecheck, lint and format:check pass. Screenshots were reviewed in en and zh-CN at 1440 and 390 px.

