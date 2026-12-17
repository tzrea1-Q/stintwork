# 28 — Answer permissions in the timeline like the reference

Status: ready-for-agent
Blocked by: 21, 26

## What to build

In the maintainer's second walkthrough (2026-12-17), the permission request panel "looks ugly". It is a tinted card docked above the composer. The header is small grey text: "Codex · Stint: …", then "等待批准 · {command}". The command repeats in monospace below, a large empty gap follows, and then three pill buttons. Meanwhile the timeline row for the same tool shows "Codex / {command} / 等待批准" as three loose unstyled lines.

Ticket 21 assumed the reference docks permission requests at the composer. It does not. The reference (`apps/web/src/components/chat/TimelinePendingApprovalRow.tsx`, which renders `ComposerPendingApprovalActions.tsx` and `ApprovalText.tsx`, under ADR 0026) answers a permission in the timeline row of the tool that asked:

- The row reads `>_ {command}`, with the command in monospace at foreground colour.
- Under it, a single line holds an amber clock icon and "Waiting for approval", then " · Decline  Approve  More". These are small text buttons, Approve emphasised, and More opens the remaining options.
- The composer placeholder becomes "Send a message to decline and redirect the agent".
- The thread list shows an "Approval" badge.

Reference screenshots, rendered from the reference's dev replay of the "approval" and "showcase" scenarios, are outside the repository at the maintainer's local `reference-shots/t3-approval.png` and `t3-showcase.png`.

## Acceptance criteria

- [ ] A pending permission is answered in its tool row as in the reference: the command or file line, then the waiting line with Decline, Approve and More. The permission dock above the composer and its duplicated command are removed. Questions, plan approvals and the reply panel from ticket 26 keep their places.
- [ ] The composer placeholder while a permission waits reads "发送消息以拒绝并让 {agent} 改做别的" / "Send a message to decline and redirect {agent}". Sending declines the permission and delivers the message, as the reference does, using the existing permission answer and reply endpoints.
- [ ] The row scrolls into view when the permission arrives, and focus moves to Approve when the composer is empty and unfocused. Alt+A and Alt+D keep working for the oldest pending permission. Needs you and the work item card keep showing that an approval is waiting.
- [ ] Answered permissions keep ticket 21's compact line.
- [ ] Unit tests cover the row states (waiting, answering, failed answer, answered). Browser specs render the same scene as `t3-approval.png` (one command waiting, Supervised/Ask mode) at 1440, 1024, 768 and 390 px in en and zh-CN, both colour schemes at 1440 and 390, with screenshots, keyboard access and assertLayout. Update the specs that expect the permission dock: `request-dock`, `approvals`, `steps-and-replies`, `stint-recovery`, `requests` and `permission-mode`. Apply the [frontend guide](../../../docs/agents/frontend.md).
