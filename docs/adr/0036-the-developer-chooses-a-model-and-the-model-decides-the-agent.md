<!-- SPDX-License-Identifier: Apache-2.0 -->
# The developer chooses a model and the model decides the agent

Accepted by the maintainer for M23.

The developer chooses a model when creating a work item and may change that choice later. The model identifies its agent. Creation offers the project's last-used model, falling back to the first stage's configured agent and its default model. Effort and permission remain developer choices.

Every later start, including ticket sequencing, a fix and re-review, uses the work item's current model choice and its agent. Only a work item without a model choice uses the stage's configured agent. If the chosen agent needs preparation or sign-in, the authorized start waits for the existing preparation or sign-in action. A model that is no longer offered falls back to its agent's default and is reported; permission is never raised automatically.

This supersedes the part of [ADR 0033](0033-advance-the-workflow-between-developer-gates.md) that starts each stage with its configured agent. Existing API clients may continue to send an agent; a creation request containing only a model resolves its agent from the model catalog.
