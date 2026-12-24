<!-- SPDX-License-Identifier: Apache-2.0 -->
# The gate shows what the developer approves

Accepted for M23.

For local Spec and Tickets stages, the agent writes the output before asking for approval. The stage gate replaces a skill's separate confirmation; the developer reads the output there and can reply with changes. Creating GitHub issues is externally visible, so the agent still asks before creating them.

The gate card shows the spec or tickets it will approve. When a stint waits at a non-evidence gate, it offers the gate card if its conditions other than memory proposals are met, otherwise a reply request. Evidence gates retain their existing behavior. A waiting message includes the information needed to decide.

This extends [ADR 0033](0033-advance-the-workflow-between-developer-gates.md).
