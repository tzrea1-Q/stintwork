<!-- SPDX-License-Identifier: Apache-2.0 -->
# Approve Review over failed checks with a reason

Accepted by the maintainer for M23.

The developer may approve Review when failed checks are the only unmet gate condition, after giving a non-empty reason. Record the failed check names, the commits they ran on and the reason in the approval commit and the conversation. Undecided findings, stale evidence and all other unmet conditions still block approval.

This supersedes only the requirement that failed checks themselves block approval. [Review and workflow decision](0033-advance-the-workflow-between-developer-gates.md) · [M23 spec](../../.scratch/the-workflow-runs-itself/spec.md)

[ADR 0039](0039-approving-review-accepts-what-is-left.md) supersedes the requirement that undecided findings block approval.
