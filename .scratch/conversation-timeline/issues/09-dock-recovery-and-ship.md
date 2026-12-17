# 09 — Keep recovery and Ship decisions above the composer

Status: ready-for-agent
Blocked by: 07

## What to build

Let the developer recover a paused start or finish shipping without finding the original stint. Keep existing start, retry and Ship authority unchanged. [Stories 15–16 and 18](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [ ] Show paused starts, preparation, sign-in and recovery with the reason and applicable continuation action. Preserve the chosen model, agent, permissions and existing recovery safeguards. Do not collect credentials or start work merely because a request appeared.
- [ ] Show the reviewed commit and destination for Ship. Preserve explicit local merge, GitHub publication and pull request authorization, required checks and merge confirmation. Inspecting, switching or replaying a request never publishes or merges.
- [ ] Exercise a failed start, retry and refresh alongside a second request, then local and GitHub Ship paths with fixtures. Verify scope, count, focus return, failure recovery and read-only outcomes without duplicate starts or writes. Only a recorded merge means Shipped.
- [ ] Verify English and Simplified Chinese across requests, Needs you, confirmations, recovery errors, tooltips and accessible announcements. Preserve commands, external errors and project content verbatim.
