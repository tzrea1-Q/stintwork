# 41 — Let the agent resolve merge conflicts at Ship

Status: ready-for-agent
Blocked by: 39, 40

## What to build

The maintainer chose **Merge locally** for `conversation-timeline` (2026-12-21) and got "There are merge conflicts with the main branch. Send back to resolve them." Main had moved on by four pull requests and 24 files conflicted. **Send back** reopens Implement and leaves a note; the developer then has to start a stint, explain the task, and pass Implement and Review again by hand.

Offer **Resolve with <agent>** / `让 <Agent> 解决冲突` next to the conflict list. One click starts a stint that resolves the conflicts, and the workflow then runs checks and one re-review on its own, as it does after a fix. The developer comes back to one decision at the Review gate, then ships.

## How it works

- The server starts the merge, not the agent: `git merge --no-commit --no-ff <main commit>` in the work item's worktree. An agent whose sandbox cannot write Git metadata can still do the work, and the merge is always against the commit the developer saw.
- The stint is a `fix` stint in Review with its own cause, `{ mergeConflicts: { mainBranch, mainCommit, paths } }`. Review is reopened in the same commit that records the request; earlier gates keep their approvals. Workflows without an evidence gate reopen the last stage before Ship that has a skill, and end at its gate.
- The brief names the conflicted files, the commits on each side since the merge base, and asks the agent to keep the intent of both sides, leave no conflict markers, not commit, abort or restart the merge, and run focused checks. Anything it cannot decide goes in the handoff's Unresolved.
- Finishing the stint concludes the merge with a two-parent checkpoint commit. `createCheckpoint` uses `git commit --only`, which Git refuses during a merge, so it needs a merge path. Files that came unchanged from main are not held back as large or generated files.

## Acceptance criteria

- [ ] When a local merge or a pull request preview reports conflicts, and no pull request is open yet, the card shows the conflicted files, **Resolve with <agent>** as the primary action and the existing **Send back** as the secondary one.
- [ ] One click reopens Review, starts the merge and starts the stint with the work item's model and permission level. The conversation shows one system event: which commit of main is being merged and how many files conflict.
- [ ] When the stint finishes with no unresolved items and no conflicts left, its checkpoint is a merge commit whose second parent is the recorded main commit. Checks and one re-review follow without a click. After approval, **Merge locally** succeeds if main has not moved.
- [ ] If conflict markers or unmerged paths remain when the stint ends, or the handoff has unresolved items, no checkpoint is made with them in it. The card says what is left, and offers Continue and **Discard this merge**, which returns the worktree to its commit from before the merge.
- [ ] Stop, a crashed agent and an app restart in the middle all keep the merge in progress, and Continue picks it up again. The merge is never started twice or against another commit.
- [ ] While a merge is unfinished, approving a gate, shipping, and starting an unrelated stint in that worktree are refused with a reason.
- [ ] If the worktree has uncommitted changes, or the conflicts have disappeared, nothing is changed and the card says so.
- [ ] The re-review's brief tells the reviewer that the range contains a merge, and to judge the resolution rather than all of main's changes.
- [ ] An ADR records this path and adds it to decision 0033's Ship section. `docs/getting-started.md` is updated. `GLOSSARY.md` gains a term only if one is needed.
- [ ] Tests with real repositories: a clean resolution to a local merge, leftovers, discard, stop and continue, restart in the middle, main moving again, a dirty worktree, a file that is large on main, the refusals above, and one browser test of the whole path with the fake agent.

## Out of scope

Conflicts on a pull request that is already open. Resolving there also means pushing the branch again; it keeps **Send back** for now.
