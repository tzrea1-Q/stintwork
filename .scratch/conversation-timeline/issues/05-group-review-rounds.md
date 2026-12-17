# 05 — Follow each Review round on one card

Status: ready-for-agent
Blocked by: 01, 02

## What to build

Within a Review visit, let the developer trace each finding from the reviewed commit through the work that followed. Group by recorded links, not adjacent stints or matching commits. [Stories 9–11](../spec.md#review-rounds-and-checks)

## Acceptance criteria

- [ ] One card follows the initial review, linked automatic fix, checkpoint, check progress and re-review. Show the reviewed commit, progress, any unresolved fix or failed re-review and its reason. Keep each stint's exchanges and originals accessible inside the round.
- [ ] A developer-requested fix starts a new card referring to the original findings, with its own linked checks and re-review. An independent review starts another card even on the same commit. Keep older unlinked stints readable without inventing a relationship.
- [ ] Show each finding once with severity, location, explanation and recorded decision. Use counts or references elsewhere and preserve distinct findings with identical wording. Only the applicable latest review supplies current findings; a fix is not a verdict.
- [ ] Distinguish a valid empty report (zero) from a missing or unreadable report (unknown, with failure and available original). Never fall back to an older clean verdict.
- [ ] Test live and reopened history in English and Simplified Chinese, including a failed re-review followed by an independent review. Verify two distinct cards, accessible progress and failure text, and no duplicated reports or findings.
