# 08 — Give a conflicted ticket merge one automatic resolution attempt

Status: resolved
Blocked by: 07

## What to build

Let an agent try to resolve the paused merge once. The developer can answer its questions and see when explicit intervention is needed.

[Spec](../spec.md#conflict-and-recovery) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Record the attempt against this conflicted merge. Wait for a free place within the same five and start a separate Implement stint in the work item worktree with the current work item model and permission level. Limit its brief to this merge.
- [x] Identify the resolving stint and ticket on its requests. Keep peers’ requests intact. Its checkpoint completes the merge with both original parents. Apply the same verification as manual recovery before resuming queued merges and authorized starts.
- [x] Exercise success, failure, abandonment and unverifiable results with real merges and a controllable ACP agent. Verify a full work item waits, no sixth stint starts and a successful attempt resumes automatically. On failure preserve the work, show the reason and wait for explicit retry or manual resolution without another automatic attempt.

## Comments

### 2026-12-21 · Implementation and verification

The original ticket stint records the wait for capacity and the resolution stint ID before launch. The separate Implement stint runs in the work item worktree with the current model and permission level. Its brief identifies only this merge. The original ticket remains the source of the blocker handoff and merge evidence. The work item's authorization stays in place.

The checkpoint stages only the conflicted paths alongside Git's original staged changes. It checks the branch, both original commits and other staged entries before committing, then checks the exact parents. The manual recovery verifier still requires a completed merge, both commits in history, a clean worktree and a resolved ticket. A failed or abandoned attempt leaves the work in place. Explicit retries identify both the original ticket stint and the most recent attempt. Restart reconciliation belongs to ticket 09.

- Real Git and controlled ACP agents held five places while a ticket merge conflicted. No resolver started until a place opened. Its question was answered while a peer's permission request stayed pending. Verification resumed the queued merges and started ticket 10 within the frozen round, leaving newly eligible 07 outside it.
- The tests changed the model and permission level before the conflict, checked the resolution brief and exercised failure after an edit, abandonment, an unresolved handoff, remaining conflict markers, an unrelated untracked file, concurrent retries and manual recovery. Only one retry started and it saw the preserved edit. A changed merge parent, a closed merge or unrelated staged edits prevented a checkpoint.
- All 40 Playwright ticket sequence and ticket stint cases passed in local Chrome. Checked keyboard focus, long paths, explicit retry, verification and access to peer requests in English and Simplified Chinese at 1440, 1024, 768, 390 and 360 CSS px, with both colour schemes at 1440 and 390. Reviewed the 1440 and 390 conflict screenshots in both languages. Screenshots under `packages/web/coverage/ticket-08/` and build output remain ignored.
- Targeted Vitest regression passed all 475 tests across 21 files, including GitHub sequencing, Review conflict handling and Ship. The full suite was not run.
- Core, Git and web builds passed. Typecheck passed after narrowing a test fixture's type. Lint passed with 16 warnings and 7 infos. Vite reported ignored module directives, sourcemap and chunk size warnings. Web tests logged the existing React ref warning.
- The final focused Vitest run passed all 423 tests across 12 files, overlapping the regression run. It includes replay protection against stale attempts. Changed-file Biome formatting and Git diff checks passed.
