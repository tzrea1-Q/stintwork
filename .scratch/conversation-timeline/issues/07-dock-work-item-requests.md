# 07 — Keep the current work item's requests above the composer

Status: resolved
Blocked by: none

## What to build

Let the developer answer questions, reply, decide permissions and respond to plans while reading any part of the conversation. Use the work item's existing pending requests, independently of history scroll and folds. [Stories 15–16](../spec.md#requests-above-the-composer)

## Acceptance criteria

- [x] Show one request above the composer, defaulting to a blocker. Show the total and allow switching without resolving anything. Exclude other work items and project warnings. Count the same decision only once.
- [x] Keep the composer reachable. Answer through the existing actions, preserving queued replies and permission safeguards. Expired or historical requests cannot be answered, including after reconnect without a live callback.
- [x] Resolution leaves a read-only outcome, updates the count and exposes the next request. Clear the area when none remain. Switching work items never carries a request or response to the wrong item.
- [x] Test with simultaneous requests and another work item: scroll into history, switch requests by keyboard, inspect details, return focus, resolve a blocker and refresh. Verify the remaining actions and count, including localized Needs you text, tooltips, accessible names and announcements in English and Simplified Chinese.

## Comments

**2026-12-18 · Implement.** The current work item shows one request above the composer. Questions, permissions and plans take priority in arrival order. A waiting reply and a gate are separate requests. A queued reply adds no request and decisions covered by a gate count once. Switching preserves gate choices and keeps plan revisions separate from reply drafts. Answering advances the queue without moving the developer out of history.

Legacy permissions without a live callback now show as reconnecting. A broken pipe test exposed an early success response on Node 24. The ACP writer now waits for the stdin write callback before reporting delivery.

- 701 focused Vitest cases passed across the web app (573), agent and server suites (94) and selected stint and history cases (34). The server runs used polling outside the sandbox after it denied a local listener. They covered fake ACP delivery, broken pipes, expired requests and reconnects. The 11 footer cases passed again after the layout change.
- Chrome Playwright passed 194 focused cases after correcting short-window plan sizing. Intercepted snapshots and WebSocket updates exercised three simultaneous requests, another work item and a project warning. Keyboard switching, tooltips, focus return, localized announcements, one submission, history position, refresh and draft isolation passed in English and Simplified Chinese at 1440, 1024, 768 and 390 CSS px with dark mode at 1440 and 390. Inspected screenshots at 1440 and 390 in both languages. Build output and screenshots remain uncommitted. Screenshots are in `packages/web/coverage/e2e/ct07-final`. Coordinator review and the ticket 10 walkthrough remain separate.
- Web build, workspace typecheck, lint (14 warnings, 9 infos), changed-file Biome formatting and `git diff --check` passed. No full suite was run.
