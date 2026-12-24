<!-- SPDX-License-Identifier: Apache-2.0 -->
# Review fixes what it finds

Accepted by the maintainer on 2026-12-24.

Blocker and major findings go back to a fix without asking, up to three automatic fixes in a row. A developer send-back or a new independent Review starts a new count. The first review's minor and nit findings go into the first fix. Minor and nit findings first appearing in a re-review, or still not fixed after one, become follow-ups, recorded at approval without stopping the round.

A re-review covers the fix, not the whole branch. The developer is asked only when the gate is ready to approve, when a blocker or major remains after the third fix, or when the agent has a question.

Three full reviews of one branch with 11,000 added lines reported 9, 7 and 10 findings, each time new ones. The loop did not end by itself. This decision supersedes the matching Review wording in [ADR 0033](0033-advance-the-workflow-between-developer-gates.md).
