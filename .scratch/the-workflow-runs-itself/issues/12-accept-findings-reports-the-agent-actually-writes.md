# 12 — Accept findings reports the agent actually writes

Status: ready-for-agent
Blocked by: 09

## What to build

In the [maintainer walkthrough](10-verify-the-m23-exit.md#comments), the automatic re-review found two real issues, but its report was rejected because of a blank line between `Title:` and `### Body`. `parseFindings` in `packages/agents/src/findings.ts` requires the field lines to be strictly consecutive. The automatic round stopped, and the reason was shown in English in the zh-CN interface.

## Acceptance criteria

- [ ] `parseFindings` accepts blank lines and trailing spaces between the field lines and around `### Body`, field names in any letter case, and a `Line` written as `L12` or `12-14` (taking the first line). It still rejects unknown axes or severities, missing fields and an empty body. Unit tests cover each variant, including the real rejected reply from the walkthrough as a fixture.
- [ ] When the findings report still cannot be parsed, Stintwork asks the same agent once more for the findings in the required format, quoting what was wrong, before stopping at the gate. Only a second failure stops with the reason and Retry. A fake ACP public-action test covers both outcomes.
- [ ] Every reason shown for a missing or invalid report is localized; the agent's raw reply stays available in a disclosure. Browser specs cover the changed states at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, screenshots and keyboard access. Apply the [frontend guide](../../../docs/agents/frontend.md).
