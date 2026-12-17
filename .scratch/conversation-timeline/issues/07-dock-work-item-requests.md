# 07 — Keep the current work item's requests above the composer

Status: ready-for-agent
Blocked by: none

## What to build

Let the developer answer questions, reply, decide permissions and respond to plans while reading any part of the conversation. Use the work item's existing pending requests, independently of history scroll and folds. [Stories 15–16](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [ ] Show one request above the composer, defaulting to a blocker. Show the total and allow switching without resolving anything. Exclude other work items and project warnings. Count the same decision only once.
- [ ] Keep the composer reachable. Answer through the existing actions, preserving queued replies and permission safeguards. Expired or historical requests cannot be answered, including after reconnect without a live callback.
- [ ] Resolution leaves a read-only outcome, updates the count and exposes the next request. Clear the area when none remain. Switching work items never carries a request or response to the wrong item.
- [ ] Test with simultaneous requests and another work item: scroll into history, switch requests by keyboard, inspect details, return focus, resolve a blocker and refresh. Verify the remaining actions and count, including localized Needs you text, tooltips, accessible names and announcements in English and Simplified Chinese.
