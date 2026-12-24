# 50 — The Review gate says what to do next

Status: resolved
Blocked by: none

## What to build

In `parallel-ticket-rounds`, the automatic fix resolved the 9 findings of the first review, and the re-review reported 7 new ones. The Review gate stopped for the developer, as ADR 0033 says. The card offered only "Approve everything and go to Ship". The developer could not tell whether the earlier findings had been fixed, or how to have the new ones fixed.

Findings can only be sent back one at a time, and the first one sent back starts a fix with that finding alone. The server already accepts several finding IDs, or all open findings, in one `findings/send-back` request; the web app never uses this.

After the next round the card listed 10 findings as "Round 2 · Review finding 17" with a file and line, but without their titles, and three buttons each. The developer asked again what they were supposed to do.

This waits for `parallel-ticket-rounds` to be merged, because that work item also changes `CloseStageCard.tsx`.

## Acceptance criteria

- [x] When findings are open and the workflow has an implementation stage, the gate card offers "Send all 7 back to Codex" / "全部退回给 Codex 修复（7 条）" next to approving. It starts one fix stint with every open finding.
- [x] While a blocker or major finding is open, sending back is the primary action and approving everything is secondary.
- [x] The card says what the round did: how many findings the fix addressed, that the re-review found new ones, and that the developer decides what happens next.
- [x] The card leads with one recommended next step in plain words: fix the major findings, run the checks again, or approve.
- [x] Each finding shows its title. The number and the file are secondary, and the body can be opened in place.
- [x] Findings can be selected, so that the developer can send some back in one fix and accept the others with one reason.
- [x] The Review overlay offers the same action. Its per-finding "Send back" says that it starts a fix with only that finding.
- [x] The developer can add a note, which reaches the fix stint's brief.
- [x] Unit tests and a browser spec in both languages at 1440 and 390 px.

## Comments

- The earlier-findings disclosure records fixed and not-fixed counts; the summary and open list report the current findings and recommendation. Browser specs cover both languages and widths. Web and core Vitest passed (2,846 tests); typecheck, lint and format check passed. Browser execution was blocked in this sandbox by EPERM when binding 127.0.0.1:4178; the browser specs require execution outside the sandbox.

- Verified outside the sandbox: the Review gate browser specs pass, and the screenshots were checked in both languages at 1440 and 390 px.
