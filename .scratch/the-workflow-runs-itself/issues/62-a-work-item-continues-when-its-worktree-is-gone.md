# 62 — A work item continues when its worktree is gone

Status: resolved
Blocked by: none

## What to build

A work item's branch `stintwork/<slug>` can outlive its worktree, for example after the directory is deleted or the worktree is removed with Git. Six parked work items in this repository are in that state. Two things go wrong:

1. **Starting fails.** `ensureWorktree` (`packages/git/src/index.ts`) finds no registered worktree and runs `git worktree add -b stintwork/<slug> … HEAD`. Git refuses because the branch exists. Reproduced with a scratch repository on 2026-12-25. If the directory was deleted but is still registered, `lstat` throws a raw `ENOENT` instead.
2. **The app shows an old state.** Without a worktree the project snapshot reads the work item from main. Approvals and memory decisions made on the branch are missing: a work item whose Clarify was approved shows Clarify as unapproved and asks again for memory proposals that were already accepted. A start or approval from this view would act on the wrong stage.

### Behaviour

**The branch has commits that main does not have.** The work item conversation shows one card: the worktree is gone, the branch still holds the work, with how many commits it has of its own and how many it is behind main. Its one action, **Restore worktree**, checks the existing branch out again at the usual path. The snapshot then reads the branch, so the stage, approvals and decisions are the real ones and the normal flow continues. Restoring starts no stint.

Until it is restored, the work item offers no start, gate approval, stage close or memory decision, and Needs you raises nothing for it that comes from the old copy on main. The server refuses these requests with a named reason; the web app does not only hide them.

**The branch has no commits of its own** (its tip is an ancestor of main's HEAD). Nothing can be lost or misread, so there is no card. Starting a stint works as a first start does: the worktree is created on that branch at main's current HEAD and the recorded base is updated.

**Restoring never damages anything.** It never moves or recreates a branch that has its own commits, and keeps its recorded base. It refuses, with a named reason that includes the path, when the branch is checked out in another worktree, when the target path holds files or is a symlink, or when the stale registration is locked. It replaces only this work item's own stale registration and never runs a general `git worktree prune`.

Shipped work items are not affected. Local and GitHub-tracked work items behave the same.

Bringing an old branch up to date with main is out of scope.

## Acceptance criteria

- [x] A work item with an approved Clarify on its branch and no worktree shows the restore card, not a Clarify gate. After **Restore worktree** it shows its real stage and approvals, and the next stage can be started.
- [x] Both cases work: worktree removed with Git, and directory deleted while still registered.
- [x] A branch without own commits starts directly from main's current HEAD, with the base updated.
- [x] Every refusal above has a named reason in `en` and `zh-CN`, and leaves branches, files and other worktrees unchanged.
- [x] Until restored, start, approval, close and memory-decision requests are refused by the server, and automatic advancing does not touch the work item.
- [x] Repeated and concurrent restore requests are harmless.
- [x] Branch comparisons are cached by branch tip and main HEAD, so refreshing the snapshot runs no extra Git process while neither changes.
- [x] Server and Git tests use real Git. A browser spec covers the card in both languages and colour schemes, at desktop and narrow widths, by keyboard, and with a refusal.

## Comments

Codex implemented this; Claude reviewed and verified it on 2026-12-25.
- **Real branch:** in a clone of this repository, `achive-work` showed Clarify as missing its worktree (5 own commits, 338 behind) and refused approval and start with the named reason. Two concurrent restores took 3.1 s. Afterwards it showed Spec with the Clarify approval of 2026-12-04, no repeated memory proposals, an unchanged branch tip and no stint. `watcher-misses-new-files`, which has no commits of its own, showed no card.
- **Changed in review:** the first guard re-read all stint logs on every write request; the restore hold blocked **Resume sequence**; the card was restyled to match the next-step card; focus moves to the start button after a restore.
- **Checks:** 1,902 browser tests and all unit tests outside the server pass. In the parallel server run, the 250 ms responsiveness limit and one 60 s timeout failed under load; both pass alone, with the same start latency as before (135-144 ms).
