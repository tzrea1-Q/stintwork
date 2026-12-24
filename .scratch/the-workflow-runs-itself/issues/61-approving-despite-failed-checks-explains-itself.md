# 61 — Approving despite failed checks explains itself

Status: resolved
Blocked by: 57

## What to build

The dialog "Approve with failed checks" says "Record why Review is approved while checks failed", then lists five check names with 40-character commits and an empty text box. The developer asked what they were meant to write. Four of the five checks had not run at all (ticket 57), and the fifth had failed in one timing test. The dialog said neither.

ADR 0034 requires a reason. It does not require the developer to work out what happened.

## Acceptance criteria

- [x] The dialog opens with one sentence on the situation: how many checks failed, how many did not run. Each failed check shows the most useful line of its output, for example the failing test's name, and opens to the excerpt. No full commit is shown.
- [x] "Run the checks again" is the recommended action, in the dialog and on the gate card. Checks that did not run are not offered for approval as failed.
- [x] The reason is chosen from a few prepared ones ("The failure is unrelated to this work", "Verified another way", "Known problem, fixed later") or written freely. One is enough to continue; details are optional. The recorded reason is the chosen text plus the details.
- [x] The dialog says in one line what approving does: findings that will be accepted, and that the reason is kept with the approval.
- [x] The dialog stays open with progress while the approval is being recorded, and shows an error in place if it fails.
- [x] Unit tests and a browser spec in both languages at 1440 and 390 px.

## Comments

- Verified outside the sandbox: the approve-failed-checks and Review gate browser specs pass, and the screenshots were checked at 1440 and 390 px.
