// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { approvalTextParts } from "./approval-text-parts";

test("keeps a long command and names invisible controls", () => {
  const command = `git apply <<'PATCH'\n${"x".repeat(40_000)}\nPATCH`;
  const result = approvalTextParts(command);
  expect(result.hiddenLength).toBe(0);
  expect(result.parts.map((part) => part.text).join("")).toBe(command);
  expect(approvalTextParts("echo\u001b").parts.some((part) => part.named)).toBe(true);
});
