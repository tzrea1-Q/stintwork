# 35 — Make a pending permission hard to miss, and settle answered ones

Status: done
Blocked by: 34

## What to build

Ticket 28 moved permission requests into the timeline, as in the reference. In the maintainer's walkthrough (2026-12-17, `conversation-timeline`, ticket 03) the result was hard to see and looked poor:

- The pending request was one small monospace line with "等待批准 · 拒绝 批准 更多" under it, between other command rows. A later command row sat below it, so it was not even the last thing on screen.
- Every answered request stayed expanded as a paragraph in body text: the whole command, wrapped over four or five lines, followed by "允许一次 · 你". Two such paragraphs took a third of the viewport.

The reference keeps the pending approval as its own row and never folds it into a work group (`MessagesTimeline.logic.ts`, `isPendingApproval`, which removes it from the collapsed entries). Because everything else around it is folded (ticket 34), it stands out. Once answered, it settles into the ordinary tool row with no extra block. Its row is `TimelinePendingApprovalRow.tsx`, with the actions from `ComposerPendingApprovalActions` and the text from `ApprovalText`.

## Acceptance criteria

- [x] A pending permission is always visible as its own row, outside any folded run, and is placed after the run it belongs to so that it is the last work row of the turn. It keeps the reference's "Waiting for approval · Decline · Approve · More" actions and keyboard shortcuts.
- [x] Compare our row with the reference side by side at 1440 and 390 px in both languages. Match its type size, weight, spacing and the waiting colour. Record what was compared and any deliberate difference in this ticket.
- [x] An answered permission renders as the ordinary command row, which can be folded into its run. Who answered and how (for example "允许一次 · 你") is shown as one short muted line inside the expanded entry, not as a paragraph with the full command.
- [x] Browser specs cover a pending permission after a long folded run, and answered permissions inside a folded run, at 1440 and 390 px in both languages.

## Comments

- 2026-12-17 Codex: Moved pending permissions after their work run and settled answered permissions into tool entries with a short answer line. Added derivation and browser coverage; browser execution and side-by-side visual comparison remain for the coordinator.
- 2026-12-17 — Claude: compared screenshots at 1440 and 390 px in both languages with the reference's approval captures. Folded, the run is one summary row and the pending permission is the last row, with the reference's "Waiting for approval · Decline · Approve · More" line in the waiting colour. Deliberate difference: our pending command uses the 14 px conversation row size rather than the reference's smaller monospace line, so it reads as the turn's one open action. An expanded answered entry shows the command block and one 12 px muted line ("Allow once · You"); I aligned that line flush with the command block. The Alt+A/Alt+D race (a disabled in-flight row captured the shortcut) is fixed; `request-dock.spec.ts` keyboard passed 48 of 48 repeats. Browser specs for permissions, requests, approvals, timeline and work rows: 378 of 378.
