// SPDX-License-Identifier: Apache-2.0
import type { StintEvent } from "@stintwork/core";

type Permission = Extract<StintEvent, { type: "permission_request" }>;
type Tool = Extract<StintEvent, { type: "tool_call" }>;

export function permissionSubject(
  request: Permission,
  tool?: Tool,
  events?: readonly StintEvent[],
): string {
  if (request.details) {
    try {
      const command: unknown = JSON.parse(request.details)?.rawInput?.command;
      if (typeof command === "string" && command) return command;
      if (
        Array.isArray(command) &&
        command.length &&
        command.every((part) => typeof part === "string")
      )
        return command.join(" ");
    } catch {
      // Older permission details may be plain text.
    }
  }
  if (!tool && events) {
    let foundRequest = false;
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index];
      if (!foundRequest) {
        foundRequest =
          event.type === "permission_request" &&
          event.requestId === request.requestId &&
          event.attemptId === request.attemptId;
      } else if (event.type === "tool_call" && event.toolCallId === request.toolCallId) {
        tool = event;
        break;
      }
    }
  }
  return (
    tool?.command ||
    tool?.locations?.map((location) => location.path).join("\n") ||
    request.title ||
    request.toolCallId
  );
}
