# 02 — Approve Review from the banner

Status: ready-for-agent
Blocked by: 01

## What to build

Bring the evidence gate into the shared approval banner. `stints.ts` currently reports `not-manual-gate` for evidence gates, and `requests/queue.ts` suppresses the close card; `gates.ts` and `review-evidence.ts` already calculate findings, checks, risky-path and commit freshness requirements. Reuse those conditions and the multi-stint decisions from 01; do not weaken the separate Ship merge gate or start the next stage yet. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Review displays the report, finding decisions, configured checks, risky paths, memory proposals and Unresolved items in the existing approval banner; unavailable or invalid evidence explains the blocker and its action. Approval works with an open or finished Review stint after the necessary close steps.
- [ ] Undecided findings, failing or missing checks, unaccepted risky paths and stale or unknown evidence prevent approval. Rejecting a memory file that changes reviewed content requires fresh evidence; bookkeeping-only changes retain the existing freshness rules. Ship remains a separate developer action.
- [ ] Fake ACP public-action tests cover each evidence blocker, successful approval and rejection-induced staleness. Browser specs cover Review approval, a blocker and Retry at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).

## Comments
