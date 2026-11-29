<!-- SPDX-License-Identifier: Apache-2.0 -->
# v0.3 interaction baseline

## Method

On 2026-11-29 the coordinator drove a running v0.3 build in a real browser at `localhost:4317`, with a 1280×800 viewport. The build came from main on 2026-11-28 (built 18:09 local time). The work item was M21 “Desktop shell” (`desktop-shell`). Every stage used Codex 0.172.0 with adapter 2.1.1 and the Edit freely permission level. The maintainer supplied the two Clarify answers.

The log counted one developer action per click, key press, typed submission or dialog choice. Measurement began with creation at 07:16 UTC and stopped at 08:44 UTC, after ticket 01 of 6 was resolved in local commit `ed95195` on `stintwork/desktop-shell`. The remaining tickets need Electron and a real Mac and continue outside the measured flow. This is a partial feature measurement, not a count through merge.

## Totals

| Category | Actions |
|---|---:|
| Navigation | 18 |
| Scheduling | 13 |
| Creation | 6 |
| Permission | 6 |
| Answers | 4 |
| Memory proposal review | 3 |
| Gates | 3 |
| Reading | 2 |
| **Total** | **55** |

About 12 actions needed developer judgement: typing and saving two answers, accepting three memory proposals, approving three gates and opening two outputs to read. The other roughly 43 were navigation, scheduling, dialog confirmations and handling permission requests.

| Stage | Actions | What happened |
|---|---:|---|
| Create | 6 | Created the work item and selected its milestone. |
| Clarify | 17 | Three stints, two answers, three memory proposals and the gate. |
| Spec | 5 | Started a stint, read the spec and approved the gate. |
| Tickets | 6 | Started a stint, read six tickets and approved the gate through Needs you. |
| Implement ticket 01 | 21 | Started a stint and handled six permission requests. |
| **Total** | **55** | Through ticket 01, not merge. |

## Findings

1. The developer could not reply inside a stint. The agent's questions ended its turn and the stint finished with a handoff. The developer answered in the handoff's Developer note, which the next brief consumed, then started another stint. Clarify took three stints for two answers.
2. The live stint kept showing “Streaming live · Agent is working” after the agent's turn ended.
3. Each stage needed Start stint and Start in Brief preview. The first stint also needed Prepare and start: the first Start only selected the agent source.
4. Approving a gate did not start the next stage's stint.
5. Each stint's edit to `GLOSSARY.md` or a decision record created a separate memory proposal. Three proposals for two files needed individual acceptance before the Clarify gate could be approved.
6. The detail panel's Approve Tickets button stayed disabled without a reason even though the gate showed “1 of 1 conditions met”. Approving it in Needs you worked.
7. Edit freely still produced six permission requests during ticket 01: package smoke, the full test suite and reruns of two known-flaky tests, including one in a `/tmp` clone. Each took three actions: open Needs you, choose a response and close it. Allow always matched only the exact command string.
8. Creating a work item did not open it. Before creation, Overview's Next up pointed to an M4 work item. The milestone picker listed all 25 milestones, including 19 already shipped, without defaulting to the current one.
9. Every brief listed all 26 decision records under “Read first”, without a relevance filter.

## Estimate and M23 target

Ticket 01 cost 21 actions: two to schedule, 18 for six permission requests and one additional close. With five tickets left and the Implement, Review and Ship gates, a feature of this size would take roughly **100–150 actions** in v0.3. This is an estimate, not a measured total through merge; future tickets and permissions could differ.

M23 must beat this baseline with one developer action per gate plus Clarify answers, from creation to merge.
