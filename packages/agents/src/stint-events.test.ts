// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { normalizeStintUpdate } from "./stint-events.js";

test("tool input preserves a command or file path for the live timeline", () => {
  const kinds = new Map<string, string>();
  expect(
    normalizeStintUpdate(
      {
        sessionUpdate: "tool_call",
        toolCallId: "c",
        kind: "execute",
        title: "Run command",
        rawInput: { command: "pnpm test", secret: "not retained" },
      },
      kinds,
    ),
  ).toEqual([
    {
      type: "tool_call",
      toolCallId: "c",
      kind: "execute",
      title: "Run command",
      command: "pnpm test",
    },
  ]);
  expect(
    normalizeStintUpdate(
      {
        sessionUpdate: "tool_call",
        toolCallId: "r",
        kind: "read",
        title: "Read file",
        rawInput: { file_path: "/work/a.ts" },
      },
      kinds,
    ),
  ).toEqual([
    {
      type: "tool_call",
      toolCallId: "r",
      kind: "read",
      title: "Read file",
      locations: [{ path: "/work/a.ts" }],
    },
  ]);
});
