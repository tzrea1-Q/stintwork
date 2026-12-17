# 03 — Show each system event on one line

Status: ready-for-agent
Blocked by: none

## What to build

Let the developer scan system facts and spot warnings without opening the details. Apply the same presentation to live events and recorded history. [Stories 8 and 19](../spec.md#messages-and-events)

## Acceptance criteria

- [ ] Give each start and its cause, checkpoint, permission or memory decision, gate outcome, recovery and merge one collapsed line per fact. Do not repeat the same fact in separate banners and history rows.
- [ ] Keep event type, result and any warning visible together. Keyboard expansion reveals available paths, errors, commits, failed checks and decision reasons. Contain wrapping or scrolling within the details.
- [ ] On a language switch, render known past and live events, errors and accessible names in the selected language. For unknown legacy events, provide a localized explanation and disclose the original. Do not translate project content, commands or external output or rewrite history.
- [ ] In a real browser at 360 CSS px in English and Simplified Chinese, exercise long paths and errors. Verify a single collapsed line, no clipped warnings, reachable details and no horizontal page overflow.
