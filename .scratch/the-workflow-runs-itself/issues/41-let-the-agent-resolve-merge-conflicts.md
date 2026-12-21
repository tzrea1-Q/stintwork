# 41 — Let the agent resolve merge conflicts at Ship

Status: done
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

- [x] When a local merge or a pull request preview reports conflicts, and no pull request is open yet, the card shows the conflicted files, **Resolve with <agent>** as the primary action and the existing **Send back** as the secondary one.
- [x] One click reopens Review, starts the merge and starts the stint with the work item's model and permission level. The conversation shows one system event: which commit of main is being merged and how many files conflict.
- [x] When the stint finishes with no unresolved items and no conflicts left, its checkpoint is a merge commit whose second parent is the recorded main commit. Checks and one re-review follow without a click. After approval, **Merge locally** succeeds if main has not moved.
- [x] If conflict markers or unmerged paths remain when the stint ends, or the handoff has unresolved items, no checkpoint is made with them in it. The card says what is left, and offers Continue and **Discard this merge**, which returns the worktree to its commit from before the merge.
- [x] Stop, a crashed agent and an app restart in the middle all keep the merge in progress, and Continue picks it up again. The merge is never started twice or against another commit.
- [x] While a merge is unfinished, approving a gate, shipping, and starting an unrelated stint in that worktree are refused with a reason.
- [x] If the worktree has uncommitted changes, or the conflicts have disappeared, nothing is changed and the card says so.
- [x] The re-review's brief tells the reviewer that the range contains a merge, and to judge the resolution rather than all of main's changes.
- [x] An ADR records this path and adds it to decision 0033's Ship section. `docs/getting-started.md` is updated. `GLOSSARY.md` gains a term only if one is needed.
- [x] Tests with real repositories: a clean resolution to a local merge, leftovers, discard, stop and continue, restart in the middle, main moving again, a dirty worktree, a file that is large on main, the refusals above, and one browser test of the whole path with the fake agent.

## Out of scope

Conflicts on a pull request that is already open. Resolving there also means pushing the branch again; it keeps **Send back** for now.

## Comments

2026-12-21 Codex: Implemented the Git, server and interface path and added the routed browser spec. Focused real-repository and fake-agent server tests and web unit tests passed in earlier steps. The routed browser spec could not run because this sandbox refused the local test server socket (EPERM); it is not a real end-to-end fake-agent browser run. Restart with a merge in progress was tested, but abrupt process-crash recovery was not verified. Those acceptance items remain open.

2026-12-21 Codex: Added and passed real-repository fake-agent tests for a process crash after one of two resolutions, concurrent Continue refusal, a moving main branch, a second resolve request during the merge, and continuation after a stopped-server restart. Added an unstubbed real-server browser flow with isolated temporary cache paths; it was typechecked but not run. The browser acceptance item remains open for the maintainer.

2026-12-21 Claude: Ran `resolve-conflicts-flow.spec.ts` against a real server, a temporary repository and the fake agent: it passes from the refused local merge to the shipped work item. Audited the screenshots in both languages and themes: one primary action once conflicts are reported, the unfinished merge on the composer banner, no ordinary start offered during a merge, and the running banner attached to the composer. Fixed keyboard focus, which was lost when the conflict section replaced the button that was pressed.
