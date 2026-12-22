# 04 — Run a ticket round with at most five unfinished stints

Status: resolved
Blocked by: 01, 02, 03

## What to build

Start independent members of an authorized ticket round together. Show their progress in Implement and merge their results one at a time while the other agents keep working.

[Spec](../spec.md#what-can-start) · [Decision 0041](../../../docs/adr/0041-parallel-ticket-rounds.md)

## Acceptance criteria

- [x] Reserve a place and a unique ticket before launch. Enforce five unfinished stints per work item across automatic and manual requests, including retries and recovery. Concurrent requests cannot claim the same ticket or last place twice. Separate work items have independent limits.
- [x] Count stints waiting for a reply, plan or permission and interrupted stints. A finished stint frees its place even while its merge waits. Exclude that ticket from new starts. Refill from eligible round members in ascending number order.
- [x] Serialize merges per work item in recorded completion order, breaking ties by ticket number. Verify each result before credit. Stop new starts and merges on a conflict. Show ticket progress, blockers, active count, waits, pending merges and verified results beside the selected exchanges.
- [x] Use real branches and controlled ACP finishes. Hold five of six independent tickets open including waits, race duplicate requests and prove 06 waits for a place. With 07 blocked by 01, freeze all six initial members and show 07 stays outside after 01 merges. Verify simultaneous finishes, ordered ancestry and stopping at the round boundary.

## Comments

### 2026-12-21 · Implementation and verification

Local Implement rounds now reserve each eligible member in number order. One project server holds the work item ownership lock across its ticket stints. Reservations, open turns, waits, interruptions and recovered stints share the five places. Ending a stint frees its place while its result retains its ticket in the merge queue. The server orders merges by recorded end time and ticket number, verifies ancestry and resolution, and stops dispatch and merging on a blocked result.

The conversation shows the active count, verified results and pending merges. Ticket progress shows blockers, waits, interruptions and merge state alongside the selected exchanges. All-ticket dependency dispatch remains in ticket 05. GitHub Issues keeps its sequential path.

- Real Git worktrees and controllable fake ACP processes held 01–05 open with a permission request, an incomplete plan, replies and an interrupted turn. Two simultaneous authorizations produced one accepted request. A second work item reached five independently, with only one of three competing requests taking its last place.
- The clean run froze 01–06. Explicitly finishing 01 released 06 while the first merge was held. Concurrent finishes queued behind it. The test checked each checkpoint’s ancestry and each first parent against recorded completion order. Ticket 07 became eligible but stayed outside the round. Main stayed at the original commit. A separate queue test covered equal timestamps.
- In the conflict run, 08 and 09 filled places before 01 conflicted on shared.txt. Ticket 06 then checkpointed, three results remained pending and 10 stayed unstarted despite a free place. A restart test preserved two open ticket identities and the original round.
- Focused Vitest runs passed 320 core, Git and server tests and 194 web tests. Follow-up runs passed 33 sequence and merge tests and 8 round and conversation tests, including the expanded conflict fixture. Counts overlap. The full suite was not run.
- All 26 Playwright ticket sequence and ticket stint cases passed in local Chrome. Checked keyboard access, focus return, long titles and layout in English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px, both colour schemes at 1440 and 390, plus 360 for ticket stints. Reviewed the progress screenshots at 1440 and 390 in both languages. Screenshots in packages/web/coverage/ticket-04/ and build output remain ignored.
- Core, Git and web builds, pnpm typecheck, pnpm lint, Biome formatting on changed source files and git diff --check passed. Lint reported 16 warnings and 7 infos. Vite warned about chunk size and the web tests logged the existing Avatar ref warning.
