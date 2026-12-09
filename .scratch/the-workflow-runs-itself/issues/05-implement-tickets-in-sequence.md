# 05 — Implement tickets in sequence

Status: ready-for-agent
Blocked by: 03

## What to build

Extend the orchestrator's recorded start intent to one eligible ticket at a time. `stints.ts` currently leaves an ordinary completed turn waiting for a reply, and the tracker already parses ticket status and dependencies; do not use an agent's message as a completion signal. Existing `brief.ts`, stage-agent selection and checkpoint handling supply each ticket stint. A manually started ticket must join the sequence without a second active stint. Keep the failure paths safely paused for 06. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] After Tickets approval, a `ready-for-agent` ticket whose dependencies are resolved starts; select in dependency order, breaking ties by number, and allow an independent ready ticket past a deferred one. Each stint receives its ticket brief, ends only after a normal turn with no queued reply, question, plan or permission and a resolved tracker ticket, and produces one handoff and checkpoint before the next start.
- [ ] A ticket started by hand during Implement joins the sequence. After the last ticket resolves, its stint also finishes and the Implement approval banner appears with no open stint. With tickets unresolved, the gate cannot pass. Each transition records cause, agent and ticket in the existing divider/banner; proposals and Unresolved items remain undecided for 01.
- [ ] Fake ACP public-action tests inspect tracker state, history, intent, checkpoints and ordering, including ties, deferred dependencies, a manual start and the last ticket. Browser specs verify the sequence and gate at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
