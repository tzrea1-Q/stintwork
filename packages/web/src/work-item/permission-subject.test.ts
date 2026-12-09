// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import type { StintEvent } from "@stintwork/core";
import { permissionSubject } from "./permission-subject";

const request: Extract<StintEvent, { type: "permission_request" }> = {
  type: "permission_request",
  requestId: "request",
  toolCallId: "tool",
  title: "Request title",
  kind: "execute",
  automatic: false,
  options: [],
};
const tool: Extract<StintEvent, { type: "tool_call" }> = {
  type: "tool_call",
  toolCallId: "tool",
  title: "Shortened title",
  command: "tool command",
  locations: [{ path: "file.ts" }],
};
test("permission subject prefers request command, then tool command, paths and title", () => {
  expect(
    permissionSubject(
      {
        ...request,
        details: JSON.stringify({ rawInput: { command: "full command\nsecond line" } }),
      },
      tool,
    ),
  ).toBe("full command\nsecond line");
  expect(
    permissionSubject(
      { ...request, details: JSON.stringify({ rawInput: { command: ["echo", "hello"] } }) },
      tool,
    ),
  ).toBe("echo hello");
  expect(permissionSubject({ ...request, details: "old plain text" }, tool)).toBe("tool command");
  expect(permissionSubject(request, { ...tool, command: undefined })).toBe("file.ts");
  expect(permissionSubject(request)).toBe("Request title");
  expect(permissionSubject(request, undefined, [tool, request])).toBe("tool command");
  expect(permissionSubject(request, undefined, [request, tool])).toBe("Request title");
});
