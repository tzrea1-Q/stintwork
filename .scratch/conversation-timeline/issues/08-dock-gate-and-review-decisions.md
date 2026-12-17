# 08 — Explain and resolve gate and Review blockers above the composer

Status: ready-for-agent
Blocked by: 06, 07

## What to build

Show why a gate cannot pass and what the developer can do before they try to approve. Keep the decision above the composer even when evidence or confirmation opens separately. [Stories 11 and 14–17](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [ ] Cover gates with or without an open stint. Surface undecided memory proposals and unresolved handoff items from all relevant stints, including those discovered after checkpointing. A decision handled inside the gate card is not a second request.
- [ ] Preserve whole-file restore warnings, explicit confirmations, change requests and approval authority. Exercise a retry after partial progress: do not repeat a completed handoff, checkpoint or decision. Folding history never advances the workflow.
- [ ] Explain undecided findings, missing or unreadable reports and missing, running, failed or stale check evidence. Offer only applicable actions, including report recovery, finding decisions, sending findings back and rerunning checks. Refer to evidence without copying findings.
- [ ] Keep the failed-check warning and reason requirement visible when an override is allowed. Exercise a second blocker and stale evidence to verify neither can be bypassed. Resolving one blocker updates the remaining conditions and leaves earlier outcomes read-only.
- [ ] Test scrolling, switching requests, opening evidence, returning keyboard focus and refreshing mid-decision. Verify gate, Review and Needs you copy, dialogs, errors and accessibility text in English and Simplified Chinese.
