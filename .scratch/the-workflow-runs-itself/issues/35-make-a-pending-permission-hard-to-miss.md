# 35 — Make a pending permission hard to miss, and settle answered ones

Status: ready-for-agent
Blocked by: 34

## What to build

Ticket 28 moved permission requests into the timeline, as in the reference. In the maintainer's walkthrough (2026-12-17, `conversation-timeline`, ticket 03) the result was hard to see and looked poor:

- The pending request was one small monospace line with "等待批准 · 拒绝 批准 更多" under it, between other command rows. A later command row sat below it, so it was not even the last thing on screen.
- Every answered request stayed expanded as a paragraph in body text: the whole command, wrapped over four or five lines, followed by "允许一次 · 你". Two such paragraphs took a third of the viewport.

The reference keeps the pending approval as its own row and never folds it into a work group (`MessagesTimeline.logic.ts`, `isPendingApproval`, which removes it from the collapsed entries). Because everything else around it is folded (ticket 34), it stands out. Once answered, it settles into the ordinary tool row with no extra block. Its row is `TimelinePendingApprovalRow.tsx`, with the actions from `ComposerPendingApprovalActions` and the text from `ApprovalText`.

## Acceptance criteria

- [ ] A pending permission is always visible as its own row, outside any folded run, and is placed after the run it belongs to so that it is the last work row of the turn. It keeps the reference's "Waiting for approval · Decline · Approve · More" actions and keyboard shortcuts.
- [ ] Compare our row with the reference side by side at 1440 and 390 px in both languages. Match its type size, weight, spacing and the waiting colour. Record what was compared and any deliberate difference in this ticket.
- [ ] An answered permission renders as the ordinary command row, which can be folded into its run. Who answered and how (for example "允许一次 · 你") is shown as one short muted line inside the expanded entry, not as a paragraph with the full command.
- [ ] Browser specs cover a pending permission after a long folded run, and answered permissions inside a folded run, at 1440 and 390 px in both languages.

## Comments
