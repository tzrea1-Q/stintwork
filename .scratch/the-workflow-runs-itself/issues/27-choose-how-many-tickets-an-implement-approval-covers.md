# 27 — Choose how many tickets an Implement approval covers

Status: ready-for-agent
Blocked by: 05, 06, 26

## What to build

In the maintainer's second walkthrough (`conversation-timeline`, 10 tickets, 2026-12-17), the Tickets gate's button read "批准并开始工单 01 · Codex". The maintainer concluded that only ticket 01 was approved. In fact the sequence from ticket 05 runs every eligible ticket in dependency order without further approval. The maintainer also wants to approve a smaller scope deliberately: one round of tickets whose dependencies are met, or one ticket. Running tickets in parallel is a separate M24 work item; this ticket keeps them sequential.

A round is the set of `ready-for-agent` tickets whose blockers are all resolved at the moment the round starts. For `conversation-timeline` the first round is 01, 02, 03, 04 and 07.

## Acceptance criteria

- [ ] The approval that starts Implement offers three scopes:
  - **All tickets** is the primary action, labelled with the count, for example "批准并依次实现 10 张工单 · Codex" / "Approve and implement 10 tickets in order · Codex".
  - **This round only** lists the round's ticket numbers.
  - **One ticket** names the ticket.

  Each scope shows its execution order in an expandable list, numbers and titles in dependency order.
- [ ] The chosen scope is recorded with the start intent. The sequence pauses with a clear reason when the scope is exhausted: "第 1 轮已完成" / "Round 1 done", or "工单 01 已完成" / "Ticket 01 done". The paused sequence banner (ticket 06) then offers the same three scopes for the remaining tickets. "All tickets" behaves as today.
- [ ] A restart while a scoped sequence runs resumes with the same scope (ticket 09's recovery).
- [ ] Unit and fake ACP public-action tests cover each scope, including a round whose tickets unblock later tickets mid-round (those wait for the next round), the pause reasons, and recovery. Browser specs cover the three-scope approval and the paused banner at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
