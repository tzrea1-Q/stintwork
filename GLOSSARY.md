# Stintwork

A local workbench where one developer takes software work through guided workflows, handing it between coding agents in stints while the project's intent and memory live in the repo.

## The work

**Project**:
One git repository opened in Stintwork, together with its project memory and work items.
_Avoid_: Workspace, repo (when the product concept is meant)

**Last project**:
The project the desktop app will reopen on its next launch. Choosing a project with **Open Project…** makes it the last project on this Mac.

**Milestone**:
A named, dated group of work items that together deliver something worth shipping. The roadmap is the ordered list of milestones.
_Avoid_: Epic, release, sprint

**Work item**:
One feature, bug or quick task being taken through a workflow. Its files live in its own feature folder.
_Avoid_: Issue, task, card (a card is how a work item looks on the board)

**Folder name**:
The name of a local Markdown work item's directory under `.scratch/`. The work item keeps its original title for display.

**Ticket**:
A thin slice of a work item's implementation, with its own status and the tickets that block it.
_Avoid_: Subtask, issue, story

**Ticket round**:
The set of all `ready-for-agent` tickets in a work item whose blockers are resolved when the round starts. Its membership stays fixed even as more tickets become eligible.

**Spec**:
The agreed description of a work item's intended outcome, including its acceptance criteria.
_Avoid_: PRD, requirements doc

**Shipped**:
A work item whose change is merged. Distinct from a stint finishing or a stage being done.
_Avoid_: Done, complete (ambiguous between stint, stage and work item)

## Workflows

**Workflow**:
The ordered stages a type of work item goes through, such as Feature, Bug or Quick task.
_Avoid_: Pipeline (that is a view), process

**Stage**:
One step of a workflow, such as Clarify, Spec or Review. A stage is done only when its gate is passed.
_Avoid_: Step, phase, column (a column is how a stage looks on the board)

**Gate**:
The condition that ends a stage: the developer's approval, passing checks, or a merge.
_Avoid_: Checkpoint (that is a commit), approval (one kind of gate)

**Gate card**:
Where the developer reviews the current gate's conditions and makes a decision. The conversation keeps the outcome once the decision is made.

**Skill**:
A packaged set of agent instructions that a stage invokes, such as `/to-spec` or `/implement`.
_Avoid_: Command, prompt, plugin

## Agents and stints

**Agent**:
A coding agent used under the developer's own login, such as Claude Code, Codex, Grok Build or Antigravity CLI.
_Avoid_: Model, bot, harness, runtime

**Agent source**:
Which executable a stint uses: **Installed** is the developer's compatible CLI; **Bundled** is the pinned fallback prepared by Stintwork on explicit first use.
_Avoid_: Agent version (a version does not identify its source)

**Stint**:
One agent session on one stage of a work item, optionally on one ticket. It starts from a brief and stays open across the developer's replies; ending it collects a handoff and checkpoints when possible.
_Avoid_: Run, session, job, task

**Conversation**:
The chronological record of a work item's stints, grouped by stage. It includes exchanges between the developer and agents, system events and gate decisions.
_Avoid_: Thread, chat, session

**Brief**:
What Stintwork gives an agent at the start of a stint: the skill to invoke, pointers to the files to read, the last handoff, and what changed since.
_Avoid_: Context, prompt (the prompt is the brief's rendered text)

**Handoff**:
The agent's account at the end of a stint: where it stopped, what is unresolved, and the suggested next step.
_Avoid_: Summary, notes, report

**Checkpoint**:
The commit Stintwork makes when a stint ends, so the next stint starts from a recorded state.
_Avoid_: Snapshot, save point, WIP

**Fix stint**:
A stint in which the implementation agent addresses review findings while the work item stays in Review, started automatically or by the developer.

**Follow-up**:
A minor or nit finding recorded at Review approval for later work.

**Re-review**:
A Review of a fix and its effects, following an earlier Review.

**Review round**:
A review and any automatic fix, checks and re-review that follow from it. An independent review or a fix stint requested by the developer starts a new round.

**Permission level**:
How much a stint may do without asking the developer: Ask, Edit freely, or Autonomous. Stintwork translates it into each agent's own modes.
_Avoid_: Mode (an agent's own setting), sandbox

## The developer's attention

**Attention item**:
Something only the developer can resolve: an agent's question, a permission request, a gate approval, a stale approval, a review, or a memory proposal. "Needs you" is the list of open attention items, followed by project warnings. Project warnings are not attention items.
_Avoid_: Notification, inbox item, decision (reserved for decision records)

**Project memory**:
Everything durable an agent should know about the project: AGENTS.md, the glossary, decision records, specs, tickets and their comments.
_Avoid_: Context, knowledge base

**Memory proposal**:
A change to project memory suggested by an agent during a stint, which the developer accepts or rejects.
_Avoid_: Memory update, suggestion

**Decision record**:
A short note in project memory of a hard-to-reverse decision and why it was made.
_Avoid_: ADR (fine as the file convention, not as the product word)

## Views

**View**:
One way of presenting the same project: Overview, Pipeline (a board of stages), Lists, or Cockpit.
_Avoid_: Layout, mode, theme

**Overview**:
The home view of a project, showing its progress, attention items and recent activity.
_Avoid_: Dashboard, cockpit

## Chinese terms

Product and agent names stay unchanged. Stint and Agent are also left untranslated.

| English | 简体中文 |
|---|---|
| Project | 项目 |
| Last project | 上次打开的项目 |
| Milestone | 里程碑 |
| Work item | 工作项 |
| Folder name | 文件夹名称 |
| Ticket | 工单 |
| Ticket round | 工单轮次 |
| Spec | 规格 |
| Shipped | 已交付 |
| Workflow | 工作流 |
| Stage | 阶段 |
| Gate | 关卡 |
| Gate card | 关卡卡片 |
| Skill | 技能 |
| Agent | Agent |
| Agent source (Installed / Bundled) | Agent 来源（已安装 / 内置） |
| Stint | Stint |
| Conversation | 会话 |
| Brief | 简报 |
| Handoff | 交接 |
| Checkpoint | 检查点 |
| Fix stint | 修复 Stint |
| Review round | 审查轮次 |
| Permission level | 权限级别（问询 / 自由编辑 / 自主） |
| Attention item | 待处理事项 |
| Needs you | 待你处理 |
| Project memory | 项目记忆 |
| Memory proposal | 记忆提案 |
| Decision record | 决策记录 |
| View / Pipeline | 视图 / 流水线 |
| Overview | 概览 |
