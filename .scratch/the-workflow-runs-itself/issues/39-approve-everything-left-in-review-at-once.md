# 39 — Approve everything left in Review at once

Status: ready-for-agent
Blocked by: none

## What to build

The maintainer walked `conversation-timeline` through Review (2026-12-21). The re-review reported 11 findings. The card said Review was done and waiting for approval, but **Approve and enter Ship** stayed disabled until all 11 had been opened and marked one at a time in the Review page: 11 commits in 43 seconds. Marking them "resolved" to get past the gate also recorded something untrue, since nothing had been fixed.

Let the developer approve Review in one click with findings still open. The button says what it does: **Approve all and enter Ship** (`全部批准并进入交付`).

Approving this way accepts what is left. It never marks a finding resolved.

## Acceptance criteria

- [ ] When only undecided findings, unaccepted risky paths, or both stand between the developer and approval, the primary button is enabled and reads **Approve all and enter &lt;next stage&gt;** / `全部批准并进入<下一阶段>`. With nothing undecided it keeps its present label.
- [ ] One click records every open finding of the current report as `accepted`, and every unaccepted risky path as accepted, with the reason "Accepted when approving Review" and the developer's name. All decisions and the approval go into as few commits as the existing writers allow, never one per finding.
- [ ] The card already lists the open findings with their severity. It also states in one line how many findings and risky paths this click accepts, so the count is visible before clicking.
- [ ] The server owns the operation: the close-stage request carries the exact finding ids and risky path blobs the developer saw. If the set has changed since, nothing is written and the card shows the new set.
- [ ] A failure halfway leaves a state that Retry can finish, with no duplicate decisions.
- [ ] If failed checks also remain, the button opens the existing reason dialog, which also names what will be accepted. Decision 0034's requirement for a reason stays.
- [ ] Missing or invalid reports, stale evidence, running or missing checks, an active stint, a pending fix, unfinished merges and undecided memory proposals still behave as they do now.
- [ ] Deciding findings one at a time, sending them back, and accepting with a specific reason all still work, both on the card and in the Review page.
- [ ] A new ADR records that approving Review accepts what is left undecided, and supersedes the line in 0034 that undecided findings block approval, and 0033 where it says the same. `docs/getting-started.md` is updated.
- [ ] Tests: server (several findings, risky paths, a changed set, failure and retry, failed checks with a reason, each condition that still blocks), the card, and one browser test that goes from 11 open findings to Ship in one click, in English and Chinese.
