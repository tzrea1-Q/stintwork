# 38 — Dock a pending permission above the composer

Status: ready-for-agent
Blocked by: none

## What to build

After ticket 35, a pending permission is the last row of its turn, with "等待批准 · 拒绝 批准 更多" under a one-line command. In the maintainer's walkthrough (2026-12-18) this was still not good enough:

- The command was cut off, so the person could not see what they were approving.
- Nothing said why the agent was asking.
- The actions looked like plain text, not buttons.
- "Always allow" was hidden under "More".
- Once the timeline scrolled, the request was out of sight.

The maintainer chose to dock the request above the composer, where it stays visible, as a reply box does when the agent waits. This goes beyond the reference, which keeps the request in the timeline.

## Acceptance criteria

- [ ] While a permission is pending, a panel is docked directly above the composer, whatever the timeline's scroll position. It shows:
  - the agent and what it wants to do ("Codex 想运行一条命令" / "Codex wants to run a command");
  - why it is asking, when the request says so (for example "writes outside the worktree: /private/tmp", from the request's paths or sandbox fields);
  - the full command in a wrapped monospace block, at most about six lines high, with the rest scrollable;
  - real buttons: Approve (primary) and Decline, with their keyboard shortcuts (⌥A, ⌥D), and the agent's "always allow" option, if it offers one, as a visible secondary button with its own text ("Always allow commands starting with …").
- [ ] With several pending permissions, the panel shows the oldest and says how many are waiting.
- [ ] The composer's placeholder keeps saying that sending declines and redirects the agent.
- [ ] The timeline keeps one compact "Waiting for approval" row at the request's place, which scrolls to and focuses the panel. After an answer, ticket 35's settled command row is unchanged.
- [ ] Focus: a new permission moves focus to the panel's Approve button only when nothing else has focus, as ticket 28 does today. Answering returns focus to the composer.
- [ ] Browser specs at 1440, 768 and 390 px in English and Chinese cover:
  - a long command;
  - the "always allow" option;
  - two pending permissions;
  - the panel staying visible while the timeline is scrolled up;
  - keyboard answering.

  Layout passes `assertLayout`.

## Comments
