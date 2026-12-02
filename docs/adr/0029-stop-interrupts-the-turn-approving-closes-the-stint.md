<!-- SPDX-License-Identifier: Apache-2.0 -->
# Stop interrupts the turn; approving the gate closes the stint

Status: accepted 2026-12-02 by the maintainer

The M22 walkthrough found two controls that ended a stint and a separate gate that was hard to find after stopping. Memory decisions and approval required several actions in different places.

## Decision

Stop in the composer cancels the current ACP prompt turn. The stint remains open for another reply. A less prominent action ends a stint without approving and keeps the stopped end state and checkpoint handling.

At a manual gate, the developer chooses **Approve and move to <next stage>** while the stint waits or after it has finished or stopped. The same card collects the handoff in the developer's language, checkpoints once, presents memory proposals and Unresolved items for decisions, and approves the gate. Proposals are accepted by default; the developer can uncheck them and sees the whole-file restore warning. If proposals appear only after the checkpoint, the card pauses for their review. It shows progress and allows retry without repeating completed steps. Starting the next stage remains separate in M22.

## Consequences

This supersedes the separate Finish stint action in [ADR 0028](0028-keep-stints-open-across-replies.md); replies still share the stint and busy replies remain queued. Stopping a turn is not a checkpoint. The stage-close flow must retain durable progress, decisions and failure evidence across retries and recovery. An abandoned stint can still reach its manual gate later.
