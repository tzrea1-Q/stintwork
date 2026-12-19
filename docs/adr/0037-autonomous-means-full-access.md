<!-- SPDX-License-Identifier: Apache-2.0 -->
# Autonomous means full access

Accepted by the maintainer for M23 on 2026-12-17.

Autonomous gives the agent its most permissive supported mode. It can change files outside the worktree and use the network without asking. Stintwork answers remaining permission requests with allow once, never allow always; requests without allow once go to the developer. Questions remain with the developer. Work items retain their own worktrees and checkpoint commits.

This supersedes the Autonomous worktree boundary in the permission levels section of [the plan](../plan.md). Ask and Edit freely are unchanged. Agent capabilities still determine what they can enforce.
