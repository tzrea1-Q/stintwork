# 12 — The agent speaks the developer's language

Status: ready-for-agent
Blocked by: none

## What to build

Sync the setting in `packages/web/src/i18n/language.tsx` with a project-local server preference under `.stintwork/local/`, using `packages/core/src/brief.ts` (`compileBrief`) and `packages/server/src/stints.ts` for the agent instructions and stint lifecycle. [Spec](../spec.md#implementation-decisions)

## Acceptance criteria

- [ ] Settings' en or zh-CN choice is stored as an uncommitted project-local preference under `.stintwork/local/` and synced with the interface. The interface still works when storage or the server preference is unavailable. Without a stored preference, server-started stints default to English; future M23 server starts use the stored preference.
- [ ] Every brief, reply, Finish prompt and handoff request instructs the agent to write to the developer in the selected language; code, identifiers, commit messages and repo documents follow project conventions. Record the chosen language with the stint and use it across recovery and restarts, even if the preference subsequently changes.
- [ ] Through public start, reply and finish server actions, inspect the prompts actually sent to a fake agent for both languages, default, persistence and restart/recovery. Unit-test preference and prompt logic, including unavailable storage; preserve existing action contracts.
- [ ] Add a Playwright spec at 1440 and 390 px in en and zh-CN: changing the language in settings updates the stored preference, survives refresh and is shown with the stint.
