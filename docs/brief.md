# Stintwork — v0.4 brief

Updated 2026-11-28 · Originally drafted 2026-10-08 · Name decided 2026-10-09: **Stintwork** — agents work in stints and hand over; the work continues.

## 1. One line

Open a project, state what you want, and let agents carry each work item through its workflow while you decide at gates.

## 2. Who v1 is for

You first: a solo developer maintaining a real application over weeks, using Claude Code, Codex and Grok Build. Then 3–5 developers like you. Not teams, enterprises, or first-time prototypers yet.

## 3. Decisions so far

| Question | Decision |
|---|---|
| Where durable state lives | Markdown in the repo, committed |
| Form | Desktop app, macOS first; `npx stintwork` remains for developers and CI |
| Interacting with agents | Conversation UI over ACP; a terminal fallback becomes viable in the desktop app |
| First workflow method | mattpocock/skills |
| Primary view | The work item conversation; Pipeline stays as an overview |
| Implementation reference | T3 Code, [ADR 0026](adr/0026-adapting-t3-code-source.md) |
| Name | **Stintwork** |

## 4. Principles

1. **Value before setup.** Useful in the first minute. The whole vocabulary is three concepts.
2. **Files are the source of truth.** The app is a lens and a runner. Delete it and nothing is lost.
3. **Adopt formats before inventing them.** Agents and skills already read and write them.
4. **Derive state; don't duplicate it.** Status comes from files, `git` and `gh`. The app stores only what nothing else records.
5. **Useful with one agent.** Using several agents is a choice per stage, not a system to configure.
6. **Stay thin over agents.** Drive the official CLIs. Never read or store credentials.
7. **The workflow runs itself; you decide at gates.** The next stage starts after approval.

## 5. Concepts

| Concept | What it is | Where it lives |
|---|---|---|
| **Project** | A git repo | The repo |
| **Work item** | A feature or bug going through a workflow | `.scratch/<slug>/` |
| **Stint** | One agent's turn on one stage of a work item, optionally on one ticket | `.stintwork/local/stints/` (gitignored) |

Tickets (`issues/NN-*.md`) appear inside a work item as its task list, not as a fourth top-level concept. Agents are detected on your PATH. Each stage has a default agent, which the developer can override in the composer.

## 6. On-disk format: adopt mattpocock's conventions

mattpocock/skills already defines a local-Markdown issue tracker (`issue-tracker-local.md` in `setup-matt-pocock-skills`). Use it unchanged, so every skill reads and writes Stintwork's data with no adapter:

```
AGENTS.md                           # canonical; "## Agent skills" block points to docs/agents/
CLAUDE.md                           # one line: "See AGENTS.md" (fixes the Claude-vs-Codex gap)
GLOSSARY.md                         # domain vocabulary        ← grill-with-docs, domain-modeling
docs/adr/NNNN-*.md                  # decisions                ← grill-with-docs, domain-modeling
docs/agents/issue-tracker.md        # says "local markdown"    ← setup-matt-pocock-skills
.scratch/<feature>/spec.md          # spec                     ← to-spec
.scratch/<feature>/issues/NN-*.md   # tickets: Status:, Blocked by:, ## Comments  ← to-tickets, implement
.scratch/<effort>/map.md            # very large efforts       ← wayfinder

# The only Stintwork additions:
.scratch/<feature>/workflow.yaml    # workflow, current stage, agent per stage, approvals (who/when/commit)
.stintwork/roadmap.md               # milestones → features (edited by you)
.stintwork/workflows/*.yaml         # workflow definitions
.stintwork/local/                   # gitignored: stint logs, handoff notes, session ids
```

**Consequence:** memory shared across vendors becomes a property of the file layout, not a feature to build. Claude, Codex and Grok all read AGENTS.md, the glossary, ADRs, the spec and ticket comments natively.

**Handoffs follow mattpocock's own rule.** His `handoff` skill deliberately writes to `$TMPDIR` and references durable artifacts rather than copying them. Per-stint handoff notes therefore live in `.stintwork/local/`. Anything worth keeping must land in the spec, tickets, ADRs or glossary.

## 7. Built-in workflows

**Feature**

| Stage | Skill | Output | Gate | Default agent |
|---|---|---|---|---|
| Clarify | `/grill-with-docs` | Resolved questions; GLOSSARY and ADR updates | You mark it done | Claude |
| Spec | `/to-spec` | `spec.md` | Approve | Claude |
| Tickets | `/to-tickets` | `issues/NN-*.md` with blocking order | Approve | Claude |
| Implement | `/implement` per ticket | Commits on a worktree branch; ticket `Status:` | Checks pass and you approve | Any (e.g. Grok) |
| Review | `/code-review` | Findings on Standards and Spec axes | Resolve or accept and approve | Codex |
| Ship | `/pr` + `gh` | PR with CI status | You approve merge | — |

**Bug:** Diagnose (`/diagnosing-bugs`) → Fix (`/tdd`) → Review → Ship.
**Quick task:** Do → Review → Ship, with no spec. Small changes need a short path.

**Customising in v1:** copy a YAML file and change the skills, agents or gates. There is no visual editor yet.

Notes:
- User-invoked skills (`disable-model-invocation: true`) are triggered by sending the slash command as the prompt. Invocation syntax differs between agents, so each adapter handles it.
- `/implement-spec` (parallel subagents across ready tickets) can be offered as an alternative Implement mode later.

## 8. Stints: brief in, handoff out

The deterministic server orchestrator follows the workflow YAML. It starts a stint with the stage's default agent and a brief containing the skill, file pointers and last handoff. The developer can override the agent in the composer. Implement creates a worktree and runs tickets in blocking order, one stint at a time, each with a checkpoint.

Messages, tool calls, plans and permission requests appear in the conversation. When a stint ends with its handoff and stage output, a gate card asks for the developer's approval. Text sent at the gate is a change request to that stage's agent. Approval is recorded in `workflow.yaml` and starts the next stage automatically. Review findings return to a fix stint. Every stage retains a developer gate; a workflow file may later mark a gate automatic. Switching agents starts a new stint from the brief and handoff, without transferring a transcript.

## 9. Agent integration

| Agent | Path | Notes |
|---|---|---|
| Claude Code | `@agentclientprotocol/claude-agent-acp` | Built on the Claude Agent SDK; can point at your installed Claude Code |
| Codex | `@agentclientprotocol/codex-acp` | ChatGPT login or API key |
| Grok Build | Native ACP (reported) | `xai-org/grok-build`, Apache-2.0, beta since May 2026 |
| Antigravity CLI | ACP adapter | Uses the developer's own CLI and login |
| Any CLI | Real terminal (`node-pty` + `xterm.js`) | Fallback; the app still tracks files and git, but not the conversation |

- The client side uses `@agentclientprotocol/sdk` (`ClientSideConnection` over stdio).
- **Risk:** Claude over ACP goes through the Agent SDK. That is the surface whose subscription billing Anthropic changed, then paused, in 2026. Keep the terminal fallback first-class so Claude Code always works through its own CLI.

## 10. Screens

Opening a work item shows its conversation. The sidebar groups work items by stage and shows Needs you as badges. The conversation shows stints, permission requests and gate cards in order; the composer messages the running agent. A right panel holds the spec, tickets and diff. Pipeline remains an overview of the project's work by stage. Review and checks remain accessible from the work item. Views stay independent of project state (ADR 0006).

Throughout: a ⌘K command palette, `c` to create and `j`/`k` to move.

## 11. Architecture

The Electron main process starts the existing Node server and loads the web UI over localhost HTTP and WebSocket. `npx stintwork` still starts the server and opens a browser.

- **Server:** Node, TypeScript, Hono (HTTP and WebSocket).
- **UI:** React + Vite, Tailwind + Radix primitives, cmdk.
- **Files:** a chokidar watcher feeds an in-memory index; parse with gray-matter/remark. No database in v1.
- **Git:** shell out to `git` (worktrees) and `gh` (PRs, checks).
- **Stints:** JSONL event logs in `.stintwork/local/stints/`.
- **Packaging:** a pinned Electron shell and bundled server for macOS first, plus the npm package. The engine keeps its ACP adapters, brief and handoff, checkpoints, `.scratch/` index and GitHub tracker.

## 12. Not in v0.4

Teams and accounts, cloud runners, scheduled automations, a visual workflow editor, two-way GitHub Issues sync, mobile, autonomous swarms, more than one active stint per work item (parallel stints across work items are fine).

v0.2 shipped with repo preparation, UI foundations, fast first run, stint resume, GitHub tracker support and Antigravity CLI. The v0.4 milestones and release scope are in `docs/plan.md`. Outside-developer feedback and further agent support follow the plan.

## Why v0.4 changes course

Using v0.3 daily, the maintainer found that one requirement takes dozens of clicks to schedule stints, handle permissions and handoffs, accept changes, pass gates and advance stages. The developer became the scheduler, contrary to the original goal of following a standard workflow with little effort and tracking progress on a board. T3 Code's agent-driven conversation felt better: state intent, let the agent drive and stop when the developer is needed. v0.4 brings that interaction to Stintwork while retaining its gates and board.

## 13. First milestone: acceptance scenario

On one of your real repos:

1. Run `npx stintwork`. Existing specs and tickets show up, or setup is offered, in under a minute.
2. Create a feature → clarify with Claude → approve the spec → get tickets.
3. Implement ticket 01 with Grok in a worktree, and stop partway through.
4. The next day, resume ticket 01 with Codex, writing no context by hand.
5. Edit a requirement in `spec.md`. The app flags the tickets it affects.
6. Review with Codex → resolve findings → open a PR → see CI → merge.
7. The Project screen shows the feature as shipped, with the ADRs and glossary updated.

**Signals it's working:** you open it daily for your own work, you've stopped writing context prompts by hand, and an agent you switch to doesn't ask questions the files already answer.

## 14. Prior art to borrow from

- **Backlog.md:** local Markdown tasks with a web UI started via `npx`.
- **kandev:** a different agent per workflow step.
- **Vibe Kanban:** worktree and diff-review UX.
- **Archon:** workflows as YAML.
- **mattpocock's docs:** they mention users already building "a hand-built local dashboard" over this format, which is a sign of demand.

## 15. Open questions

1. **GitHub Issues.** v1 uses local Markdown only (ADR 0005). See `docs/plan.md` M11 for reading GitHub Issues through `gh` and the research spike on where specs and gate approvals live. If M11 runs long, M12 moves to v0.3 rather than delaying v0.2.
2. **Is `.scratch/` committed?** The name suggests throwaway files, but here it is the project record. Proposal: commit it.
3. **Approval provenance.** Is `workflow.yaml` in the feature folder the right place for approvals, or should they be a `Status:` line in `spec.md`?
4. **Permission levels per agent.** Map Stintwork's own levels onto each agent's modes. Codex's default "Workspace access" mode never asks. Grok has no ACP modes and follows its own config (yours is `always-approve`).

## 16. Findings from the prototype-stage spikes (2026-10-09)

Details: `docs/research/2026-10-09-spikes.md`.

- **ACP works for all three agents:** structured streaming, skill discovery and slash invocation, permission requests, cancel, and `loadSession` resume. Missing logins surface as a structured "Authentication required" error.
- **Brief and handoff work:** a fresh Codex session and then Claude Code continued a real multi-ticket task from the brief alone. They honoured a requirement changed after the handoff, asked no questions, and all checks passed.
- **Save git state when a stint stops:** interrupted work was left uncommitted, and the next stint's commit mixed in some of it.
- **Worktrees need setup:** they need a dependency install and a writable git directory. Codex's sandbox blocked commits until the git dir was added as writable.
- **The brief removes confusion, not exploration:** agents still read the files it points to.
