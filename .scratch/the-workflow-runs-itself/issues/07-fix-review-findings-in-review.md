# 07 — Fix review findings in Review

Status: resolved
Blocked by: 02, 03

## What to build

Make developer send-back start a fix stint in Review with the implementation stage's agent. `finding-decisions.ts` currently records `sent-back` and reopens Implement; `latestReviewStint` in core `review-evidence.ts` identifies the latest stint by stage alone, so a fix in Review would hide the report. Carry the selected findings in the fix brief and intent, preserve Implement approval, and distinguish fix stints from actual Review reports. Existing sent-back records and their notes are historical, not new authorization. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [x] Sending findings back from Review starts one fix stint in Review, with the chosen findings and implementation agent, and leaves Implement approval intact. The existing banner/divider records the reason and shows the fix brief and handoff; a subsequent real Review, not the fix, supplies current evidence.
- [x] Existing sent-back decisions, notes, stage and approvals remain unchanged and do not trigger a start. The developer can explicitly continue from the recorded stage. Prior finding decisions do not silently accept new findings. A workflow with no implementation stage stays at its evidence gate with an explanation and finding-decision actions.
- [x] Fake ACP public-action tests cover send-back, report selection, history and the no-implementation case. Browser specs cover the action and resulting Review conversation at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments

2026-12-09 — Claude: Implemented by Codex in four slices and verified outside the sandbox.
- A new send-back keeps the work item in Review, leaves Implement's approval unchanged, and starts one fix stint through the durable start intent. The stint uses the implementation stage's agent and carries the selected findings and the developer's note in its brief. The intent is written before the review commit and authorized only after it, so a crash before the commit starts nothing. Duplicate send-backs start one fix.
- Stints in Review record `kind: "fix"` and `findingIds`. Report selection skips fix stints, so the Review report stays current until a real Review replaces it. A fix finishes unattended after a normal turn end and collects its handoff.
- Historical sent-back records, notes and approvals stay byte-identical across restart and start nothing. The developer can continue from the recorded stage. Decisions on an old report do not decide findings in a new one.
- A workflow without an implementation stage answers 409 `no-implementation-stage`. The snapshot carries `sendBackReason`, and the Review dialog explains it beside a disabled Send back while per-finding actions stay available.
- GitHub-backed items can be sent back. The routes `memory-proposals/group-decision`, `next-start/retry` and `sequence/resume`, added in tickets 01, 03 and 06, were missing from the identity classification. They are now fresh-viewer writes with tests.
- Interface: the send-back message names the fix agent, the next-start banner describes a fix of N findings, and the conversation divider reads "Fix · Review · Codex · 1 finding sent back" with a "Fix brief" bubble and the handoff. I fixed the spec's Open review selector, the unpadded status line in the Review dialog, and the brief label.
- Checks: web 1,392 unit tests, and `review-fix.spec.ts` (12 cases) together with the `sequence-pause` and `review-close-stage` specs (60 cases in total). Typecheck, lint (14 baseline warnings) and format:check pass. The full server run under load had 23 failures. Run per file, all pass except live TCP tests that also fail on 0d8822e (`stint-history` SIGKILL/slow startup), or that time out in a teardown hook and pass on rerun (`stints` HTTP stream).

