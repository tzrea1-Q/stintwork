# 63 — A permission change covers the whole work item

Status: ready-for-agent
Blocked by: none

## What to build

In the maintainer's run of `gui-dang-yi-jiao-fu-de-gong-zuo-xiang` (2026-12-25), the permission level seemed to return from Autonomous to Edit freely by itself after some time.

Nothing reset it. Tickets 02, 03, 04 and 05 ran in parallel, all started with Edit freely. `POST /api/stints/:stintId/settings` saves the new level for the work item, but gives it only to the stint the developer is looking at. When that stint ended, the conversation moved to another running stint, whose composer still showed Edit freely:

| Local time | What happened |
|---|---|
| 18:59:47 | Autonomous chosen in ticket 02 |
| 19:06:36 | Ticket 02 merged; the conversation showed another ticket, still Edit freely |
| 19:15:30 | Autonomous chosen again, in ticket 05 |
| 19:22:01 | Ticket 05 merged; the same again |
| 19:22:04 | Autonomous chosen again, in ticket 04 |

It was more than a wrong label. The other stints waited for approvals that Autonomous would have answered: ticket 05 for 15 minutes, ticket 04 for 24 minutes and ticket 03 for more than 25 minutes.

Two related gaps, found by reading the code:

- A stint that is being prepared while the level changes keeps the level captured in its start.
- After an app restart in the middle of a turn, a level that was chosen but not yet applied to the agent's own mode is restored as a queued setting only. Stintwork's own answers (`policy` in `packages/agents/src/index.ts`) go back to the earlier level until the next turn, against ticket 36.

### Behaviour

The permission level belongs to the work item. A change, from any running stint's composer or from the idle composer, applies to every running stint of that work item at once, in the way ticket 36 describes for one stint, and to every stint of it that starts later or is being prepared. Pending permission requests that the new level answers are answered in all of them. Lowering the level works the same way.

Model, reasoning effort and speed stay per stint.

## Acceptance criteria

- [ ] With parallel stints running, choosing a level in one changes all of them: each log records the change, the composer of each shows it, and waiting permission requests in the others are answered when the new level allows it. Questions still go to the developer.
- [ ] Lowering the level stops automatic answers in every running stint at once.
- [ ] A stint that is being prepared during the change starts with the new level. No automatic start writes an older level back.
- [ ] After a server restart in the middle of a turn, the last chosen level decides Stintwork's own answers immediately.
- [ ] A stint that is ending, or whose agent is not ready yet, does not make the change fail for the others or lose it.
- [ ] Changing back to the level a stint already runs with cancels that stint's pending change, as today, while the other stints get the change they need.
- [ ] Changing the model, reasoning effort or speed affects one stint only.
- [ ] Server tests cover these with at least three parallel stints. A browser spec chooses Autonomous in one parallel ticket, lets it finish, and sees Autonomous in the ticket shown next.
