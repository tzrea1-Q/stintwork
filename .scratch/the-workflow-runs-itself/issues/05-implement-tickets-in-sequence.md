# 05 — Implement tickets in sequence

Status: resolved
Blocked by: 03

## What to build

Extend the orchestrator's recorded start intent to one eligible ticket at a time. `stints.ts` currently leaves an ordinary completed turn waiting for a reply, and the tracker already parses ticket status and dependencies; do not use an agent's message as a completion signal. Existing `brief.ts`, stage-agent selection and checkpoint handling supply each ticket stint. A manually started ticket must join the sequence without a second active stint. Keep the failure paths safely paused for 06. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] After Tickets approval, a `ready-for-agent` ticket whose dependencies are resolved starts; select in dependency order, breaking ties by number, and allow an independent ready ticket past a deferred one. Each stint receives its ticket brief, ends only after a normal turn with no queued reply, question, plan or permission and a resolved tracker ticket, and produces one handoff and checkpoint before the next start.
- [x] A ticket started by hand during Implement joins the sequence. After the last ticket resolves, its stint also finishes and the Implement approval banner appears with no open stint. With tickets unresolved, the gate cannot pass. Each transition records cause, agent and ticket in the existing divider/banner; proposals and Unresolved items remain undecided for 01.
- [x] Fake ACP public-action tests inspect tracker state, history, intent, checkpoints and ordering, including ties, deferred dependencies, a manual start and the last ticket. Browser specs verify the sequence and gate at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

### 2026-12-08 — implementation in progress

Added and unit-tested ticket selection and optional ticket storage in start intents. The orchestrator still pauses at ticket sequencing: unattended finish, continuation, recovery, and the conversation and browser changes remain to be implemented and validated.

### 2026-12-08 — server sequencing slice, incomplete

Approval now records and dispatches the first eligible ticket; a settled resolved ticket can finish with a handoff and checkpoint and start the next ticket, including a hand-started stint. A public fake-ACP test covers hand start, an unresolved next ticket and the Implement gate after the remaining tickets are resolved. The restart test is still failing: the fake agent fixture does not provide the recorded recovery verifier needed to resume, and prepared-agent recovery attempts did not reach a waiting session; this sandbox also denies process inspection. Restart remains unverified; do not mark this ticket resolved. The requested end-to-end approval-to-last-ticket and recovery coverage also remains incomplete.

Checks: close-stage 27 passed; next-start flow 16 passed; next-start and settings 8 passed. The full stints suite had 60 passes and 11 failures: three TCP listeners were denied and eight prepared-agent launch cases failed or timed out. Typecheck, lint and format checks passed after the code and test edits. No browser work was in this slice.

### 2026-12-08 — sequence continuation and divider

Added public-action coverage for Tickets approval through three resolved ticket stints and a closable Implement gate, including one checkpoint per ticket; a deferred 02 is skipped for independent 03. The hand-started test also checks that an unresolved next ticket remains open. Recovery now waits for the resumed session to be established before an unattended finish; its restart test uses the prepared adapter and recorded-agent verifier from the recovery fixtures. The sandbox cannot complete that prepared-agent recovery, so this test still needs the coordinator's outside-sandbox run.

Ticket-cause divider text is translated in English and Chinese. The browser spec covers the requested 12 width/language/theme combinations, keyboard disclosure, layout checks and screenshot artifacts; it was listed but not run here because the browser harness needs TCP. Coordinator browser review and screenshots remain pending. The focused server and divider tests pass; close-stage and next-start regression tests pass (51 tests), as do typecheck, lint and format:check. The coordinator confirmed the full stints suite passes outside the sandbox. No commit made.

### 2026-12-09 — approval banner follows ticket selection

The coordinator reports that the restart sequence test passed twice outside the sandbox, the server suites passed apart from a known SIGKILL teardown flake, and 80 browser tests passed. The next-stage choice now selects a ready ticket for both preview and approval, or returns the selection reason; the ticket approval button names that ticket and its agent. The sequence browser fixture now presents the actual start-Review action. The changed browser fixture still needs an outside-sandbox run to refresh its screenshots. No commit made.

Choice and banner checks: the ready and blocked preview/write paths, the choice unit tests, and 125 close-card/catalog units pass. In the full web run, 1,374 tests passed and one language-settings case timed out while server tests ran concurrently; that case passed on isolated retry. The close-stage run had one concurrent-load timeout (`shared-earlier`), which also passed on isolated retry; all 17 next-start flow cases passed. Typecheck, lint and format:check passed.

2026-12-09 — Claude: Verified outside the sandbox.
- `ticket-sequence-flow.test.ts` passes 4/4, twice. It covers three tickets from the Tickets approval to a closable Implement gate, a deferred ticket skipped, a hand-started ticket continuing the sequence and an unresolved one staying open, and a restart with a waiting resolved stint.
- With the server, core and web suites, 2,478 of 2,479 tests pass. The failure is the known `Language.test.tsx` timeout under load. In an earlier run, a SIGKILL teardown test also failed; that is the file-watcher problem recorded in conversation-surface 27.
- Browser: `ticket-sequence`, `next-start` and `close-stage` pass. I reviewed the zh-CN screenshots: dividers read "工单 01 完成后自动开始", the Tickets banner names the first ticket and the Implement gate reads "批准并开始审查 · Codex".
- The preview and the write now take the next start from one decision (`nextStageChoice`).

