# 06 — Inspect the spec, tickets and committed diff beside the conversation

Status: ready-for-agent
Blocked by: 01

## What to build

Open a right panel without losing the current message or interrupting the stint. Use the configured tracker for the spec and tickets, and the existing work item Git comparison for Diff. [Spec, story 7](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] For local Markdown, show the work item’s own spec and ticket details from its worktree once one exists. Test a main-checkout copy with different content. For GitHub, show the parent spec, sub-issue tickets and the existing freshness state, including unavailable data.
- [ ] Diff identifies the compared revision and shows committed changes from the merge base with the main branch to the work item branch’s HEAD. Make an uncommitted edit and verify Diff still shows the previous revision. Commit the edit and verify the open panel refreshes to the new HEAD.
- [ ] Distinguish an empty diff, a missing worktree and a failed read. Preserve existing hidden-content handling. In a browser fixture, switch between two work items with different specs, tickets and diffs and verify all three panels follow the selected work item, including when an earlier read finishes late.
- [ ] Check 1440, 1024, 768 and 390 px in English and Simplified Chinese. At narrow widths the panel opens as a sheet. Closing it restores focus to the conversation and preserves the reading position. A long diff line scrolls within its panel.
