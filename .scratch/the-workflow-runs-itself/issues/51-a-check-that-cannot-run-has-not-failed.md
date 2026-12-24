# 51 — A check that cannot run has not failed

Status: resolved
Blocked by: none

## What to build

All 5 checks of `parallel-ticket-rounds` were shown as failed. None had run: the developer's default Node had changed to a version without pnpm, so each command ended in under 0.2 s with `pnpm: command not found` and status 127. The Review gate read "Checks did not pass: test, lint, typecheck, build, format:check", which looks like broken code.

The gate card part waits for `parallel-ticket-rounds` to be merged.

## Acceptance criteria

- [x] A check whose command cannot be found or started is recorded as unable to run, separate from failed. Older logs stay readable.
- [x] The gate card and the Review overlay name the missing command and what to do, for example "Could not run: pnpm was not found. Install it, then run the checks again."
- [x] A failing script that itself ends with status 127 after running still shows its output.
- [x] A check that could not run does not satisfy the gate, and approving with failed checks does not count it as failed.
- [x] Running the checks again works without restarting the app once the command is available.
- [x] Unit tests and a browser spec in both languages.

## Comments

- Implemented command-missing results, desktop PATH refresh on retry, and bilingual guidance.
- The refreshed PATH stays in use until the app closes. A command that the shell could not start at all says so without naming a command.
- Verified outside the sandbox: the server checks file, core, web and desktop tests (2,835), the checks-line browser spec (16) and the static checks pass.
