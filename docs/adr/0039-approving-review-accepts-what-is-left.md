<!-- SPDX-License-Identifier: Apache-2.0 -->
# Approving Review accepts what is left

Accepted by the maintainer for M23.

The developer may approve Review with open findings or unaccepted risky paths. The action names their counts and records the remaining findings and current risky path blobs as accepted, with the developer's name and the reason “Accepted when approving Review”. It does not mark findings resolved. If the set changes, show the new set and ask for approval again. Other Review conditions still apply; failed checks require a reason under [ADR 0034](0034-approve-review-over-failed-checks-with-a-reason.md).

This avoids requiring a separate decision and commit for every finding when the developer has decided to accept the remaining risk. It supersedes the undecided-findings line in ADR 0034 and the matching Review gate wording in [ADR 0033](0033-advance-the-workflow-between-developer-gates.md).
