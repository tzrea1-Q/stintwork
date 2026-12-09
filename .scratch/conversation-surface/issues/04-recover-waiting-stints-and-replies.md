# 04 — Rejoin an unfinished stint after a restart

Status: resolved
Blocked by: 03

## What to build

When the project server restarts, restore the developer’s place in a supported stint and show what happened to each reply. Use the existing recovery and checkpoint paths. [Spec, story 8](../spec.md#implementation-decisions) · [ADR 0012](../../../docs/adr/0012-resume-unfinished-stints-after-server-restart.md)

## Acceptance criteria

- [x] Restart the project server while the agent is waiting for a reply. For a supported agent, resume the recorded ACP session, worktree, brief and permission level. The same stint is still waiting. It receives the next developer reply without rerunning the brief, collecting a handoff or creating a checkpoint at restart.
- [x] Restart with replies known to be queued and with a reply whose delivery was in flight. Preserve submission order and recorded outcomes. Resume delivery where it is known to be safe. Show the uncertain reply and let the developer decide whether to send it again. Reopening the conversation alone never resends it.
- [x] Exercise the existing interrupted/checkpoint fallback for failed or unsupported recovery. Show the stint outcome, checkpoint evidence and any undelivered or uncertain replies. Preserve the existing safeguards when ownership of the previous process cannot be verified.
- [x] Test both restart points with a fixture worktree and fake ACP session, inspecting received prompts, JSONL and Git before and after restart. Verify waiting, uncertain and interrupted states are readable at 1440, 1024, 768 and 390 px in English and Simplified Chinese.

## Comments

**Codex, 2026-11-30:** Persisted conversational launches and the reply being dispatched, resumed waiting ACP sessions without a prompt, reconstructed queued and uncertain replies from JSONL, and kept the interrupted/checkpoint fallback and ownership checks. Added bilingual delivery states and Send again for an active stint, using a new reply ID; ended stints show the recorded outcome but cannot receive replies. Legacy conversational logs without the new launch flag use the existing fallback, with conservative in-flight inference. Added core, public-action recovery and web unit tests and a 16-case bilingual, four-width Playwright fixture with screenshots. Upstream files adapted: none.

Checks: `VITEST_MAX_WORKERS=2 node_modules/.bin/vitest run --configLoader runner packages/web` passed (104 files, 1,061 tests). Core conversation and stint tests passed (44 tests); `conversation-stint.test.ts` passed (1 server test); the three new `stint-history.test.ts` recovery cases passed (141 other cases skipped). Typecheck, lint (14 existing warnings and 8 infos), format:check and `git diff --check` passed. Playwright listed 16 cases after building core; browser execution was not possible in this sandbox. The full `stint-history.test.ts` file and listening-server tests were not run here because the sandbox cannot bind ports. The coordinator must run the full server recovery file and listening-server tests, execute the new browser spec, and inspect its screenshots at 1440/1024/768/390 in en and zh-CN.

**Coordinator, 2026-11-30:** Verified. The core and server conversation-stint tests pass (4/4). The agents conversation tests and `stints.test.ts` pass (46/46). The restart tests in `stint-history.test.ts` pass 142/144 under load; the two server-only SIGKILL cases fail only under load and pass alone (24/24). The browser spec passes at 1440, 1024, 768 and 390 px in en and zh-CN (16/16). Visual audit covered a waiting stint after restart, with uncertain delivery and Send again plus a queued reply, and an interrupted stint with undelivered replies and its checkpoint.
