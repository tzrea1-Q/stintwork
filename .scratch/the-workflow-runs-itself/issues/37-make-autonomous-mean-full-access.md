# 37 — Make Autonomous mean full access, like the reference

Status: done
Blocked by: none

## What to build

In the maintainer's walkthrough (2026-12-17, `conversation-timeline`, ticket 04), the work item was set to Autonomous, yet Codex stopped for approval of `cd packages/web && PLAYWRIGHT_PORT=49174 node_modules/.bin/playwright test … > /private/tmp/ct04-e2e.log 2>&1; tail -15 /private/tmp/ct04-e2e.log`.

The reasons:

- Autonomous maps Codex to `workspace-write` (`permissionPolicy` in `packages/core/src/permission-levels.ts`), the same mode as Edit freely. Codex asks whenever it wants to leave that sandbox.
- Stintwork then answers automatically only what `permissionPaths` can prove stays inside the worktree. For Autonomous its command check is stricter than Edit freely's: it rejects any `cd`, `node`, `sh` and the like, and globs, and gets no temporary directories. Neither level allows this command.

The maintainer's decision (2026-12-17): Autonomous means what the reference's full access means. The agent runs without asking, and Stintwork answers every remaining permission request itself. The reference maps its `full-access` runtime mode to the agent's full-access mode and allows execution (`packages/provider-acp/src/server/clientPolicy.ts`, `acpClientExecuteDisposition`, at pingdotgg/t3code f98130d9).

The cost must be plain where the level is chosen. The agent can write outside the worktree and use the network. Each work item still runs in its own worktree, with checkpoint commits to go back to.

## Acceptance criteria

- [x] Autonomous maps Codex to `agent-full-access`, Claude Code to `bypassPermissions`, and every other agent to its most permissive supported mode, with the existing warning when an agent has none.
- [x] Under Autonomous, Stintwork answers every permission request automatically with the allow-once option, recorded as automatic. It never chooses an "always allow" option on the person's behalf. Questions the agent asks (elicitations) still go to the person.
- [x] Ask and Edit freely behave exactly as before.
- [x] Changing to or from Autonomous during a stint follows ticket 36: Stintwork's own answers change at once, and the agent's mode changes before the next prompt.
- [x] The level's description where it is chosen says that the agent can then change files outside the worktree and use the network without asking. English and Chinese.
- [x] A new ADR records the new meaning and supersedes the Autonomous line in `docs/plan.md` ("anything inside the worktree"). `docs/plan.md` and `docs/getting-started.md` are updated to match.
- [x] Tests: the mapping per agent, automatic answers under Autonomous (including the command above), unchanged behaviour for the other levels, and a mid-stint change to and from Autonomous.

## Comments

Codex: 2026-12-17 — Implemented full-access agent modes and automatic allow-once permission answers; questions remain manual.

Claude: 2026-12-17 — Verified. Codex maps to `agent-full-access`, Claude Code to `bypassPermissions`, Antigravity to `accept-edits` (its most permissive mode). Under Autonomous every request is answered with allow once; the policy change takes effect at once through ticket 36. ADR 0037 records the meaning. Core, agents and server permission tests pass (1132); typecheck and lint at baseline.
