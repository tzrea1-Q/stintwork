# Getting started

Take a first Feature work item through Clarify, Spec, Tickets, Implement, Review and Ship. Use a small change in a repository you can safely experiment with. The final step merges it; finishing a stint alone does not make it Shipped.

## 1. Open your project

You need Node.js 22.12 or newer, Git and at least one installed agent CLI on PATH. Start from the project's main checkout and main branch. Commit the project files you want the agent to see before its first stint.

Run this in your own project's git repository, not the Stintwork repository; npx downloads Stintwork from npm for you.

```bash
cd /path/to/your/project
npx stintwork
```

The CLI finds the git repository containing the current directory and shows that project's work items on the board. Work item worktrees are created next to the project at `<project>-worktrees/<slug>`. Running outside a git repository exits with an error. It prints a local address and opens the browser. Leave the terminal open while you use the board.

Add `--no-open` to start without opening a browser; open the printed address yourself. `--help` lists the options and `--version` prints the package version. Ctrl+C stops the server.

On macOS, closing a desktop window keeps its project and agents running. Choose **Quit Stintwork** to stop them. Turn notifications off in **Needs you**. When work needs you, the Dock icon bounces and shows the number of waiting requests.

## 2. Set up your agents

Stintwork uses your own installed agent CLIs and logins: for each agent you want it to use, install its CLI on PATH and sign in from another terminal.

| Agent | CLI | Sign in | Status |
|---|---|---|---|
| Claude Code | `claude` | `claude auth login` | Verified over ACP |
| Codex | `codex` | `codex login` | Verified over ACP |
| Grok Build | `grok` | `grok login` | Experimental; not verified end to end |
| Antigravity CLI | [`agy`](https://antigravity.google/cli) 1.5.3 or newer, below 2.0.0 | Run `agy` once and sign in yourself | Experimental |

Grok Build 1.0.77 passed the basic, commands, cancel and resume probes, but real stints on the maintainer's account were rate limited; ask-mode permissions and end-to-end behavior remain unverified. Antigravity stays in its default mode; Stintwork approves eligible in-worktree edits and safe in-worktree shell commands according to the permission level and asks about requests it cannot prove safe. After a server restart, an interrupted Antigravity stint currently falls back to a checkpoint; start a new stint yourself. Native resume is planned. Stintwork never signs in or changes agent configuration.

Stintwork includes the Claude Code and Codex ACP adapters, not their CLIs or logins; it does not handle your credentials. Set up at least one agent to start; you can set up several, choose one per stage or stint, and switch between stints.

When a missing CLI or login is detected, the agent picker disables that agent and shows an installation or sign-in hint; detected login requirements also appear in **Needs you** with the login command and **Refresh agent availability**. Sign in, refresh availability there and start another stint.

Use Claude Code or Codex for this guide.

## 3. Review Project setup and skills

Open **Settings → Project setup** at the top of the board. Stintwork reads local Markdown work items in `.scratch/`; agents find the tracker through `AGENTS.md`. Expand each preview. In a project without these files, Project setup proposes:

- `docs/agents/issue-tracker.md`: the local Markdown tracker conventions.
- `AGENTS.md`: an appended **Agent skills** block pointing to the tracker conventions. Existing content is kept.
- `CLAUDE.md`: `@AGENTS.md`, only when the file is missing.
- `.gitignore`: an entry for `.stintwork/local/`.
- `.stintwork/roadmap.md`: a starter milestone, only when the file is missing.

Required checks cover the tracker guide and agent instructions. Recommended checks cover local run data and the milestone roadmap. The glossary and decision records are informational, good-to-have items.

An existing GitHub Issues or other tracker is preserved by default. Stintwork currently shows tickets from local Markdown only; reading GitHub Issues is planned. **Switch to local Markdown** is an explicit opt-in: replacements show **Replaces N lines**, start unselected, and appear separately with expanded diffs in review. A local Markdown instruction pointer is offered only when local Markdown is used or its tracker change is selected; a different existing pointer is never rewritten.

Select the changes you want. Review the confirmation and apply them. Stintwork makes one **Set up Stintwork** commit. It refuses selected files with uncommitted changes; commit those changes yourself, then reopen Project setup. Unselected files are left alone.

Project setup shows a collapsed stage-skill summary for each agent. Expand it to see only missing or unknown skills, grouped by workflow. **Found** means a file exists in a supported location, not that the skill was tested. **Missing** means it was not found in the checked locations. **Can't tell** means Stintwork could not determine availability.

The Feature workflow uses skills from `mattpocock/skills`: `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement` and `/code-review`. If they are missing, follow Project setup's installation hint yourself:

```bash
npx skills@latest add mattpocock/skills
```

Select your agent and the needed skills. Check Project setup again afterwards. Stintwork never installs skills or changes agent configuration. Project setup does not create a glossary or decision records; Clarify can propose them when needed.

## 4. Create a work item

Press `c` on the board, or open ⌘K / Ctrl+K and choose **Create work item**. For example:

- **Title:** Add a greeting command.
- **Workflow:** Feature.
- **Milestone:** the starter milestone, or no milestone.
- **Intent:** Add a greeting command that accepts a name and prints a greeting. Cover the default and named cases with the project's existing checks.

Check the folder preview: `.scratch/add-a-greeting-command/`. Confirm creation. Stintwork writes `workflow.yaml` with the title, intent, workflow and first stage. If you selected a milestone, it updates the roadmap too. Both changes belong to one **Create work item add-a-greeting-command** commit.

The work item appears in Clarify. A spec and tickets are not needed yet. Existing folders, invalid titles and uncommitted target paths are refused rather than overwritten.

Open the work item. The stage rail lets you choose Claude Code or Codex for each stage. You can keep the same agent throughout or switch between stints.

## 5. Clarify the intent

In the Clarify section, choose **Start stint** to preview the brief. It includes the intent, project-file pointers, the last handoff and files changed since it. Choose a permission level, read its warnings, then choose **Start**:

- **Ask:** Stintwork asks you to decide permission requests it receives.
- **Edit freely:** the default. Eligible worktree edits and safe commands are answered automatically; other requests need your answer.
- **Autonomous:** the agent can change files outside the worktree and use the network without asking. Stintwork automatically answers permission requests with allow once when available. Each work item still has its own worktree and checkpoint commits.

These levels depend on the agent's capabilities. They are not an independent security boundary. In particular, Codex can execute commands without sending a permission request. Stintwork can only decide requests the agent sends.

The first stint creates a worktree on `stintwork/add-a-greeting-command`. The drawer shows its path. All stage stints use that worktree, including Clarify, Spec and Tickets. If you edit the spec or tickets between stints, edit the copies there, not the main checkout.

Clarify uses `/grill-with-docs`. Answer questions through **Needs you**. If a stint ends with unresolved handoff items, open them, write a **Developer note** and save it. The next brief includes that note. Start another Clarify stint if more work is needed.

Changes to `GLOSSARY.md`, `docs/adr/` and `AGENTS.md` appear as memory proposals in Needs you. Inspect each diff and accept or reject it. Rejection restores the whole file to that stint's starting version, including later committed changes; read the warning before rejecting.

At the end of a stint, Stintwork records a checkpoint commit when there are changes and stores a handoff. **Stop** also ends a stint and preserves its changes through a checkpoint. You can start the next stint with another agent and the recorded handoff.

When you are satisfied, choose **Approve Clarify**. This is your judgement, not a file-output check. It still needs a finished stage stint with a handoff and no open memory proposals. A stopped or failed stint does not satisfy that condition.

At local Spec and Tickets gates, the agent writes the output first. Review it on the gate card and reply with changes before approving. For GitHub Issues, the agent asks before creating issues.

## 6. Write and approve the spec

In Spec, preview and start a stint. Its brief invokes `/to-spec` and names the exact output: `.scratch/add-a-greeting-command/spec.md` in the worktree.

Read the spec shown in the drawer. Check that it describes the intended outcome and acceptance criteria. Answer any unresolved handoff items with a developer note; start another stint if the spec needs revision.

The Spec gate needs a finished stint with a handoff and a `spec.md` that parses. At minimum, the file needs a nonempty top-level Markdown heading. A file written to another folder does not satisfy this gate. The gate view names the missing output and its expected path.

Choose **Approve Spec** when the gate is ready and the content is right. Approval advances the work item to Tickets and is recorded in `workflow.yaml` with who approved, when and at which commit.

## 7. Write and approve tickets

Start a Tickets stint. The brief invokes `/to-tickets` against the work item's folder. It asks for separate files in `.scratch/add-a-greeting-command/issues/`, named `NN-<slug>.md` from `01` in dependency order.

Each ticket needs a `Status:` line and a `Blocked by:` line. New implementation tickets should use `Status: ready-for-agent`. `Blocked by: none` means there is no blocker; otherwise it lists the ticket numbers that must be resolved first.

Read the tickets in the drawer. The Tickets gate needs a finished stint with a handoff, at least one ticket, no ticket warnings and valid dependency order. Fix missing or invalid output in the worktree, or ask for another stint using a developer note.

Choose **Approve Tickets** when the gate is ready. The work item advances to Implement.

## 8. Implement each ready ticket

Choose **Start stint** on a ready ticket. Preview its brief and start it. `/implement` receives that ticket's path, the spec and project memory. It is told to finish that ticket only, set its status to `resolved`, append under `## Comments`, commit with the ticket reference and leave pushing to you.

Watch progress and answer permission requests in Needs you. If you stop a stint, inspect its checkpoint and handoff, answer unresolved items and start another stint on that ticket. The next brief includes changes you made since the handoff.

A resolved ticket satisfies its blockers, so dependent tickets become available. Repeat until all tickets are resolved. The Implement gate is manual: no active stint and every ticket resolved. It does not substitute for the Review checks.

Choose **Approve Implement** to enter Review.

## 9. Review the change and check its evidence

Choose the Review agent, then start a Review stint. Its brief invokes `/code-review` for both Standards and Spec against the work item's merge-base-to-head diff. It tells the agent not to implement fixes. The handoff and findings are recorded against the reviewed commit.

Choose **Open review** in the drawer to inspect the diff, findings and checks. Resolve a finding after fixing the change, accept it with a specific reason, or use **Send back** for changes that need more implementation. After a fix, start a new Review stint; older findings remain history, not current gate evidence.

Start the local checks from the checks panel. Results include the command, output and checked commit. By default, Stintwork selects existing `test`, `lint`, `typecheck`, `build` and `format:check` scripts from your main checkout's `package.json`. Projects with other checks can configure named commands in `.stintwork/config` in the main checkout, for example if `npm test` is your project's test command:

```yaml
permissionLevel: edit-freely
checks:
  - name: test
    command: npm test
    retryCommand: npm run test:failed
```

Use commands appropriate to your project. An explicit `checks` list replaces the defaults. Commit configuration changes before checking the work item. Checks execute in its worktree and require committed changes and no active stint.

A configured check can include an optional `retryCommand` in `.stintwork/config`.
After the check fails, Stintwork runs that command once on unchanged code. Use a
command that runs only the failed tests. With default checks, a package script
named `<check>:failed` supplies the retry command (for example `test:failed`).
The result retains both outputs and records when a retry passes.

The Review gate lists every condition:

- The latest Review stint finished and produced findings, or explicitly no findings.
- Current findings and risky paths are decided, or accepted by approving Review.
- Every configured check passed, or failed checks are approved with a reason.
- The evidence is current, not stale.
- No memory proposals remain open.

After code changes, start another Review stint and repeat the checks on the new head commit. Gate and review-decision bookkeeping alone does not make evidence stale. Accept or reject any remaining memory proposals before continuing.

When only findings or risky paths remain, **Approve all and enter Ship** shows how many it will accept. Approving records each remaining finding and current risky path as accepted with your name and the reason “Accepted when approving Review”; it does not mark findings resolved. If the list has changed, review the updated list and click again. If checks failed, give a non-empty reason in the dialog. Missing or stale evidence and the other gate conditions still block approval.

When the gate is ready, approve Review to advance to Ship. Earlier approved stages also have **Reopen** actions if you need to revisit them.

## 10. Merge and confirm Shipped

For a first work item, choose **Merge locally** in Ship. No remote or `gh` is needed. Stintwork checks for conflicts and refuses uncommitted worktree changes or overlapping uncommitted changes in the main checkout. Keep the main checkout on its main branch.

If conflicts are reported before a pull request is open, inspect the listed paths and choose **Resolve with <agent>**. Stintwork starts a merge against the displayed main commit and opens a fix stint in Review. The agent resolves the files; when the handoff has no Unresolved items, its checkpoint completes the merge, checks run and one re-review follows. Approve Review and try **Merge locally** again. **Send back** remains available if you prefer to return to implementation.

If the stint stops or leaves conflict markers or Unresolved items, the merge stays in the worktree. Use **Continue with <agent>** to resume, or **Discard this merge** to return to the pre-merge commit and lose the conflict-resolution work. Ignored files and nested repositories are preserved. Gate approvals and shipping wait until the merge is complete or discarded. If main moves again, Ship checks for new conflicts. Pull requests that are already open keep **Send back**.

On success, Stintwork merges the work item's branch, records the merge and removes its worktree and branch. The board shows **Shipped** with the merge commit. Stint history and recorded evidence remain available. If recording or cleanup fails, read the error; a merge may already have happened, so do not assume the change is unmerged.

Alternatively, with a GitHub remote and an authenticated `gh`, choose **Open pull request**. Inspect the remote, branch, base, commit and proposed text. Nothing is pushed until you choose **Confirm push and open pull request**. Once all PR CI checks pass and the approved Review evidence is current, choose **Merge pull request**, inspect the proposed merge method and confirm it. A work item with a pull request must use that path rather than Merge locally.

**Shipped means merged**, not just an ended stint or an approved gate.

## After the first work item

- **Edit roadmap** on the board adds, renames and reorders milestones, changes their status or target date, and moves work items between them. Each edit is one commit to `.stintwork/roadmap.md`.
- **Customise** on a work item or in ⌘K previews a built-in workflow, then copies it into `.stintwork/workflows/<id>.yaml` in one commit. Edit the copy's skills, agents or ordered stages yourself. The final stage must use `gate: merge` and `column: ship`. Invalid YAML is reported with a warning; an invalid override falls back to the built-in workflow.
- Bug uses Diagnose → Fix → Review → Ship. Quick uses Do → Review → Ship. Choose one when creating a work item if it fits the change better.

The durable work item files are `.scratch/<slug>/spec.md`, `issues/NN-*.md`, `workflow.yaml` and `review.yaml`. `.stintwork/config` holds permission and check settings. `.stintwork/local/` holds gitignored stint logs and handoffs. Keep the durable files committed with the project.

See the [glossary](../GLOSSARY.md) for terms, the [product brief](brief.md) for scope and the [decision records](adr/) for design choices.
