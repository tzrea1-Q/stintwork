// SPDX-License-Identifier: Apache-2.0
import { mergeStintEvent, type StintEvent, type StintLogEvent } from "@stintwork/core";

export function fixtureEvents(): StintEvent[] {
  let events: StintEvent[] = [];
  const add = (event: StintLogEvent) => {
    events = mergeStintEvent(events, event);
  };
  add({ type: "message", id: "agent-preparation-1", text: "Preparation" });
  add({ type: "conversation_state", state: "working", at: "2026-01-01T10:00:00Z" });
  for (let i = 0; i < 600; i++) {
    add({ type: "thought_delta", id: `thought-${i}`, text: `Thinking ${i}` });
    add({ type: "tool_call", toolCallId: `call-${i}`, kind: "execute", title: `Command ${i}` });
    add({
      type: "tool_call_update",
      toolCallId: `call-${i}`,
      status: "completed",
      output: `Output ${i}`,
    });
    add({ type: "file_edit", toolCallId: `edit-${i}`, path: `file-${i}.ts` });
    add({ type: "other", kind: "usage_update", update: { tokens: i } });
    if (i % 100 === 0) {
      add({ type: "message_delta", id: `message-${i}`, text: `Message ${i}` });
      add({ type: "message_delta", id: `message-${i}`, text: " continued" });
      if (i === 100) {
        add({ type: "conversation_state", state: "waiting", at: "2026-01-01T10:00:05Z" });
        add({ type: "conversation_state", state: "working", at: "2026-01-01T10:00:06Z" });
      }
    }
  }
  add({
    type: "permission_request",
    requestId: "fixture-permission",
    toolCallId: "call-599",
    title: "Fixture permission",
    kind: "execute",
    automatic: false,
    options: [{ optionId: "yes", name: "Proceed", kind: "allow_once" }],
  });
  add({ type: "message", id: "closing", text: "Latest fixture message" });
  add({ type: "conversation_state", state: "waiting" });
  add({ type: "developer_message", id: "reply", text: "Fixture reply", delivery: "queued" });
  return events;
}
