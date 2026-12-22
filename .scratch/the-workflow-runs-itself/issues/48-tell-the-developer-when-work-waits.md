# 48 — Tell the developer when work waits for them

Status: done
Blocked by: none

## What to build

Of about 53 hours of stint time in `conversation-timeline` and `parallel-ticket-rounds`, about 46 were spent waiting for an answer to a permission request. One test command waited 13.5 hours. The developer thought the agent was slow.

Three things kept the wait invisible:

- Notifications are off until the developer finds a bell inside the "Needs you" panel.
- On macOS, closing the window leaves the project server and its agents running, but destroys the page that sends notifications.
- Only the snapshot's attention items notify. An agent waiting for a reply or for an answer to a question does not.

## Acceptance criteria

- [x] In the desktop app notifications are on unless the developer turned them off. In a browser they stay off until turned on. A stored choice always wins.
- [x] A notification is sent for each new request that needs the developer: permission, question, reply, stage approval, and the existing attention items. One request notifies once, also when it is both an attention item and a conversation request. Requests already there when the page loads do not notify.
- [x] No notification while the window is focused: the request is on screen.
- [x] The notification names the work item and what is wanted. Clicking it brings the window forward.
- [x] macOS refuses notifications from builds without a Developer ID signature and does not say so to the page. The desktop app therefore also bounces the Dock icon until the app is opened, and shows the number of waiting requests on it. Both follow the notification setting.
- [x] On macOS, closing the window hides it. The page stays connected and still notifies. Clicking the Dock icon or a notification shows the same window. Quitting still ends agents and servers as before.
- [x] `docs/getting-started.md` says that closing the window keeps work running, how to quit, and how to turn notifications off.
- [x] Unit tests for the default, the stored choice, deduplication and focus. The desktop end-to-end check covers close, reopen and quit.

## Comments

Focused notification and desktop lifecycle unit tests passed, including preference, deduplication, focus and conversation request cases. Web and desktop typechecks and Biome on changed files passed. The desktop end-to-end scenario was extended for hide, reopen and quit but was not run as instructed; native notification delivery and window restoration remain to be verified there.

## Comments

2026-12-21 Claude: Measured on macOS with Electron 44.10.1 and an ad-hoc signed copy of the packaged app: a main-process notification fails at once with "Notifications are not allowed for this application", no permission prompt appears, and in the page `Notification.permission` still reads "granted" with neither `show` nor `error` following. `window.focus()` does not show a hidden window. `navigator.setAppBadge` sets the Dock badge, and `window.open` with a custom scheme reaches the window open handler.

## Comments

Dock badge, attention bounce and desktop notification click handling added. Focused unit tests passed (63 tests); web and desktop typechecks and Biome passed. The updated desktop end-to-end checks were not run; Dock behavior, native notifications and hidden-window activation remain for Electron verification.

2026-12-21 Claude: The desktop end-to-end check passes against a staged build of this code: hide, show from the page, Dock badge, reopen into the same conversation, `did-become-active`, Dock activation and quit with a recorded checkpoint. The bounce itself and a delivered system notification were not observed: the first needs the app in the background, the second a Developer ID signature.
