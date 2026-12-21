<!-- SPDX-License-Identifier: Apache-2.0 -->
# The agent resolves merge conflicts in Review

Accepted for M23.

When Ship reports conflicts before a pull request is open, the developer can ask the work item's agent to resolve them. The server starts a merge in the worktree against the exact main commit shown to the developer. A fix stint in Review resolves the files; its checkpoint completes the merge as a two-parent commit. The usual checks and one re-review follow before the developer approves and ships. An unfinished merge stays available to continue or discard.

A merge preserves both sides' history and the recorded Review context; rebasing would rewrite the work item's commits and their evidence. The server runs the merge so an agent without permission to write Git metadata can resolve files, and so it cannot accidentally select a different main commit. Workflows without an evidence gate reopen their last skilled stage before Ship instead.

This extends the Ship path in [ADR 0033](0033-advance-the-workflow-between-developer-gates.md) and the checkpoint rule in [ADR 0004](0004-checkpoint-commit-when-a-stint-ends.md).
