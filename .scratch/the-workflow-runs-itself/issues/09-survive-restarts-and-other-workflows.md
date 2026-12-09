# 09 — Survive restarts and other workflows

Status: ready-for-agent
Blocked by: 04, 06, 08

## What to build

Close the integration gaps left by 01–08. `index.ts` recovers stints and interrupted checks separately; close progress and the intent from 03 must also reconcile a ticket sequence and fix round without a window. `bundled-workflows.ts` defines Bug and Quick differently from Feature, `workflows.ts` permits custom stage IDs, and GitHub tracker freshness/identity can make a ticket or approval unsafe to act on. Exercise YAML semantics rather than workflow names. [Spec](../spec.md#testing-decisions)

## Acceptance criteria

- [ ] With no window open, restart around authorization, launch, ticket handoff/checkpoint, selection of the next ticket, fix, checks and re-review. Reconcile each recorded intent once, retain outstanding decisions and never repeat an approval or checkpoint, silently resend an uncertain reply or launch a second stint. Uncertain process ownership and interrupted checks have an actionable recovery state.
- [ ] Two windows, repeated approvals and a start failure racing approval cannot duplicate effects. Work items predating the feature and GitHub-discovered items stay inert until their first developer-started stint. Fresh GitHub tracker state participates in the sequence; stale, incomplete or ambiguous dependencies pause it safely.
- [ ] Public-action fake ACP integration tests cover Bug, Quick and a custom workflow with different stage IDs, a stage without tickets and a no-skill Ship. YAML controls stage order, agent, skills and gate; no automatic push, PR, merge or permission escalation occurs. Cover only restart and cross-workflow cases not already proved in 01–08.
- [ ] Browser specs reconnect two windows and inspect recovery at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
