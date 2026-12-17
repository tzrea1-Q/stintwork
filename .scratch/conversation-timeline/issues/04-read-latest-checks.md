# 04 — Make the latest checks readable

Status: ready-for-agent
Blocked by: none

## What to build

Show which checks count toward the current work item's gate and let the developer investigate a failure without reading every log. [Stories 12–13](../spec.md#review-rounds-and-checks)

## Acceptance criteria

- [ ] Distinguish no checks configured, not yet run, pending, running, cancelled, passed and failed. Show each latest check's name, status, duration, commit and freshness where known, using the existing evidence rules.
- [ ] Give a failure a short, bounded, readable excerpt when available. Reveal the command and available full output on demand. Clearly identify partial or unavailable output; never present an excerpt as the full log.
- [ ] Exercise live progress, cancellation, failure, a changed head and refresh. A stale pass is not a current pass. A rerun updates the latest view without pairing the new result with the earlier output.
- [ ] Verify English and Simplified Chinese statuses, errors and keyboard-accessible disclosures with long output. Preserve check names, commands and external output verbatim.
