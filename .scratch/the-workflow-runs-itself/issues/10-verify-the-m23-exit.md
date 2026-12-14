# 10 — Verify the M23 exit

Status: ready-for-agent
Blocked by: 09, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21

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

### 2026-12-09 — Claude: attempt 2 (does not count) and second fix

Attempt 2 on `41c6895` used a fresh project and an empty agent cache. Create and start stopped correctly at **Prepare and start** (the installed source needs confirmation), but confirming failed again with `source-confirmation-required`. The confirmed retry compared the whole preparation event, and real Codex adds `executable.elapsedMs`, which changes on every call. Each blocked attempt also left a "preparation failed" stint row. Fixed in `fca2b9c`: preparation is matched by its stable identity (agent, adapter, source and executable path, version and identity), the same key streaming preparation uses, and a confirmation request is no longer logged as a failed stint. 171 creation, next-start, stint and preparation tests pass outside the sandbox.

### 2026-12-09 — Claude: coordinator walkthrough (attempt 3)

**Setup.**
- **Revision and project:** revision `fca2b9c`; a fresh scratch project `textstat`, a plain JavaScript library with `npm test` and no remote, with setup commit `613129e` and an empty agent cache.
- **Agent:** signed-in Codex 0.174.0 (adapter 2.1.1, installed source). Every stint ran with model `gpt-6.2-astra`, effort `xhigh`, speed off and **Edit freely**.
- **Browser:** headless Chromium at 1440×900, driven one action at a time. The M20 baseline used 1280×800.

**Work item and stints.**
- **Work item:** `count-sentences`, "Count sentences" (Feature): creation commit `4225e88`, setup `b1b6f64`.
- **Stints:** one per stage, and each finished.

| Stage | Stint | Checkpoint | Approval |
|---|---|---|---|
| Clarify | `faf36b84` | `9a8cf12` | `54eb7e1`, after memory decisions `837df44` (GLOSSARY.md) and `357276f` (ADR 0002) |
| Spec | `49a75218` | `e082f06` | `20d912f` |
| Tickets | `4eaf2127` | `51c5ca7`: one ticket | `7df191b` |
| Implement, ticket 01 | `355bbad6` | `cbc43ce`: ticket resolved, finished unattended | `e113943` |
| Review | `3f72c176` | `e113943`: no findings, so no automatic fix | `221778a` |

- **Checks:** `npm test` ran from the Review card and passed.
- **Ship:** Merge locally fast-forwarded main to `221778a` and recorded the merge as `b57bca5`. The worktree and branch were removed, and `npm test` passes on main (2/2). There was no push, pull request or permission request beyond the plan approval.

**Count** (one action per click, key press, typed entry or dialog choice, as in M20):

| # | Category | Action |
|---|---|---|
| 1–5 | Creation | New work item; type title; click Intent; type intent; **Create and start Clarify with Codex** |
| 6–7 | Preparation | Prepare and start (shows the installed source); Prepare and start again (confirms). Needed only while the agent is unprepared. |
| 8–12 | Answers | Five structured questions, each one option choice; answers submit on their own |
| 13 | Permission | "Write the documents" (Clarify plan) |
| 14–15 | Gates | Approve and start Spec: the first click opened the details with two checked memory proposals, the second approved and accepted them |
| 16 | Gates | Approve and start Tickets |
| 17 | Gates | Approve and start ticket 01. **Ticket 01 resolved unattended** |
| 18 | Gates | Approve and start Review |
| 19 | Gates | Approve and move to Ship: only opened the evidence, because approval was blocked by checks not yet run |
| 20 | Checks | Run checks |
| 21 | Gates | Approve and move to Ship |
| 22–24 | Navigation | Open review, Close review, Work item details: looking for the merge action |
| 25 | Ship | Merge locally |

- **Through the first resolved ticket: 17 actions**, against M20's measured **55**.
- **Through the local merge: 25 actions.** M20's 100–150 is an estimate, not a measurement, so this is not compared with it.
- **Beyond one per gate plus Clarify answers:**

| Actions | What |
|---|---|
| 5 | Creation |
| 2 | First-time agent preparation |
| 1 | Plan approval |
| 1 | Extra Clarify gate click to show the memory proposals |
| 2 | Review approval: the blocked click, then Run checks |
| 3 | Navigation to reach Merge locally |

**Findings.**
1. A stint started by creation says "Started after Clarify was approved"; it should name creation.
2. At Ship the conversation offers no merge action. Merge locally lives only in Work item details → Overview (3 extra actions).
3. The collapsed Review approval card showed an enabled-looking approve button while approval was blocked. The blocking conditions and Run checks appeared only after a click. The initial Review without findings does not run checks itself.
4. With memory proposals, the first Approve click opens the details instead of approving (1 extra action per such gate).
5. After the merge, the conversation still ends at "Ship · Prepare the work for delivery." with no merge record, and the header still says Ship.
6. Prepare and start uses the same label for "show the source" and "confirm".

**Browser review.** The real work item was reviewed at 1440 and 390 px in en and zh-CN; the conversation, dividers, handoffs, findings and Ship divider render without clipping.

**Coordinator, 2026-12-09: repeatable checks at `38bf50f`.**
- Full unit suite: 4,421 of 4,423 passed. The 2 failures are the SIGKILL and slow-startup cases, which also fail on the pre-M23 base on this machine.
- Full browser suite: 1,259 passed at `33a0b77`. Nothing under `packages/web` changed after it.
- Typecheck, lint (14 warnings, 9 infos) and format:check pass.
- `pnpm desktop:build` and `pnpm desktop:check` pass.

The full unit run at `33a0b77` found a regression from ticket 08 (`61b7d7c`). A recovered conversational Review stint finished as soon as it recovered, ignoring its queued replies, because the uncertain-delivery check looked at the wrong event. Fixed in `a3ec9ac`. That fix's new-turn guard stopped a resolved ticket's stint from finishing after a restart; it was removed in `38bf50f`. Recovery now finishes a settled ticket, fix or Review stint unattended, as ADR 0033 describes, and a queued or uncertain reply keeps it open.

The maintainer walkthrough runs on the app built from `38bf50f`.

### 2026-12-13 — Claude: maintainer walkthrough (does not pass)

The maintainer ran the Feature "Reading time for English and Chinese text" (`readingtime`) on the app built from `38bf50f`. The test project was the Stintwork repository itself, with signed-in Codex, model `gpt-6.2-astra` and **Edit freely**. The work reached the Review gate after 7 h 27 min and stopped there. With the maintainer's agreement, the work item, its worktree and branch were removed without merging; its stint logs stay in the project's local data. Timings come from the stint logs.

**Where the time went.**
- 3 h 07 min: the Spec gate waiting for the developer.
- Most of each Implement and fix stint (52–61 min each): the agent ran the full Stintwork unit suite four times (26–47 min a run) and packaging smoke runs four times, because the brief says "Keep the project checks green". Ticket 17.
- 46 min: waiting for 15 command approvals, almost all commands writing a log under `/tmp`. Ticket 20.
- 42 min: Stintwork's automatic checks running the full suite again before the re-review. `test` failed on 12 timing-sensitive tests unrelated to the change, all known to be unreliable on this machine.
- About 25 min in total, spread across the run: the server blocked for 140–190 ms on every one of about 10,000 log entries, reindexing all 33 stint logs to compute the Review round. Ticket 11.

**Failures.**
1. The creation form still asks for an agent (ticket 18) and a Chinese title needs a typed folder name (ticket 19).
2. Three mid-stint model switches never took effect: each was queued until the turn ended, the stint finished unattended first, and the next automatic start used the old model. Ticket 13.
3. The plan approval's agent-original disclosure showed the question and option names, not the plan. Ticket 16.
4. Approvals were easy to miss, and no permission mode could be set for the work item. Tickets 20 and 21.
5. The automatic re-review's findings report was rejected over a blank line, so the automatic round stopped. Ticket 12.
6. The developer was stuck at the Review gate: the card listed an unmet condition as if met, the approve button was disabled without a reason, and nothing said to decide the two findings and rerun checks. Ticket 14.
7. Scrolling to the end of the diff in the Review dialog scrolled the dialog 7,384 px into blank space. Ticket 15.
8. The conversation was hard to follow after a long run: repeated briefs and handoffs per stint, findings shown up to four times, raw English findings reports and unstyled check results. This is planned as a separate conversation redesign spec for the maintainer to approve.

M23 continues with tickets 11–21, then the maintainer repeats the walkthrough in a small separate project.
