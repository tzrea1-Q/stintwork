# 51 — A check that cannot run has not failed

Status: needs-triage
Blocked by: none

## What to build

All 5 checks of `parallel-ticket-rounds` were shown as failed. None had run: the developer's default Node had changed to a version without pnpm, so each command ended in under 0.2 s with `pnpm: command not found` and status 127. The Review gate read "Checks did not pass: test, lint, typecheck, build, format:check", which looks like broken code.

The gate card part waits for `parallel-ticket-rounds` to be merged.

## Acceptance criteria

- [ ] A check whose command cannot be found or started is recorded as unable to run, separate from failed. Older logs stay readable.
- [ ] The gate card and the Review overlay name the missing command and what to do, for example "Could not run: pnpm was not found. Install it, then run the checks again."
- [ ] A failing script that itself ends with status 127 after running still shows its output.
- [ ] A check that could not run does not satisfy the gate, and approving with failed checks does not count it as failed.
- [ ] Running the checks again works without restarting the app once the command is available.
- [ ] Unit tests and a browser spec in both languages.
