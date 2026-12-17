# 06 — Pause and continue the sequence

Status: resolved
Blocked by: 05

## What to build

Complete the sequence's pause and continuation paths. `stints.ts` has separate reply, interrupt and end-without-approval actions: composer Stop cancels a turn but keeps its stint, while ending it produces a stopped stint. The tracker may have unresolved, deferred, cyclic or unavailable dependencies; do not turn those states into success or silently schedule another stint. Reuse the intent and conversation record from 03 and the sequence from 05. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] An unresolved ticket stays open, explains why and offers a reply. Stop cancels only the turn and pauses; a reply resumes the same stint and automatically re-evaluates after its next normal settled turn, with no Resume control. Queued replies and uncertain delivery retain M22 safeguards.
- [x] Ending without approval or a failed stint pauses even if the ticket is resolved, and offers an explicit Retry or Resume. No eligible ticket shows blocked, deferred, unknown or cyclic dependencies and a Resume action after tracker correction. Unavailable tracker evidence pauses without guessing; no sequence advances on a timer or window opening.
- [x] Fake ACP public-action tests exercise unresolved status, Stop/reply, failure, end without approval, cyclic or deferred dependencies, tracker failure and recovery, and verify no duplicate starts. Browser specs cover explanations and actions at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

### 2026-12-09 — implementation and validation

Added the server-derived sequence status, explicit Resume with intent reservation and retry, and localized waiting/pause banners. Stop and queued replies preserve the current stint; resumed starts record their cause. Public-action tests cover ended, failed and failed-start resumes, a paused restart, concurrent resumes, unavailable and malformed trackers, deferred, cyclic and unknown dependencies, Stop and queued replies. An incomplete tracker blocks automatic continuation until it is repaired and Resume is chosen.

The browser spec covers the requested viewport, language and theme combinations, keyboard Resume and screenshot paths. Its sandbox run could not start the web server (`listen EPERM` on 127.0.0.1:4178); the screenshots and coordinator browser review remain pending outside the sandbox. The ticket-05 prepared-agent restart regression also requires native process inspection: it times out in this sandbox, and the coordinator previously reported that fixture passing outside it before these changes. No commit made.

Validation: the full web unit run passed 1,385 tests; the subsequently changed banner, divider, catalog and status tests also passed in focused runs. The combined server regression run passed 122 tests, including the new public-action cases and close-stage/next-start suites; the ticket-05 prepared-agent restart test was the sole failure, timing out while the sandbox denied native process inspection. The additional login-retry case passed separately. Typecheck, lint and format:check passed. The browser spec and that recovery regression still need an outside-sandbox run on this change; no screenshots were produced here.

A final public-action rerun passed all nine sequence transition and Resume tests, including the running-state check. The ticket-03 login-required retry from an approved prior stage passed separately and retained its original start identity. Final typecheck, lint and format:check passed; browser screenshots and native recovery verification remain pending as stated above.

2026-12-09 — Claude: Verified outside the sandbox.
- 1,191 server and core tests pass, including the sequence status, Resume and interaction tests and ticket 05's restart test.
- `sequence-pause.spec.ts` (12 cases) and `ticket-sequence.spec.ts` pass.
- I reviewed the screenshots in zh-CN at 1440 light and 390 dark and in en at 1440 dark. Each pause uses the approval banner's layout: a title, the reason naming tickets, the fix-the-tickets hint where it applies, and a primary Resume. Waiting stays attached to the composer, with no button.
- I removed a space that had been inserted between the two Chinese sentences. The separator is now part of each language's text.

