<!-- SPDX-License-Identifier: Apache-2.0 -->
# Keep stints open across developer replies

Status: accepted 2026-11-29 by the maintainer

In the M22 Clarify run, two answers needed three stints because each agent question ended the stint with a handoff. In this Clarify, five questions appeared only in the handoff's Unresolved section, while the gate offered only Approve.

## Decision

The developer messages the running agent in the conversation. Replies continue the same stint and agent session. **Finish stint** ends the stint, collects its handoff and makes its checkpoint once. Spec will define whether an agent can also finish the stint on its own.

Messages sent while the agent is busy are shown as queued and delivered after its current turn ends. They do not interrupt it.

## Consequences

A stint covers an agent session on one stage, optionally one ticket, across the developer's replies. This partly supersedes the one-agent-turn definition in brief §5. [ADR 0004](0004-checkpoint-commit-when-a-stint-ends.md)'s checkpoint applies once, when the stint ends, rather than after each reply. A stint waiting between replies is unfinished; [ADR 0012](0012-resume-unfinished-stints-after-server-restart.md)'s suspension and recovery rules apply to it, including the checkpoint fallback if recovery fails.
