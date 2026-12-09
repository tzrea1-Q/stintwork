// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { highlight } from "./highlight";

test.each([
  "ts",
  "tsx",
  "js",
  "jsx",
  "json",
  "bash",
  "sh",
  "md",
  "yaml",
  "css",
  "html",
  "diff",
  "python",
])("highlights %s with both themes", async (language) => {
  for (const dark of [false, true]) {
    const tokens = await highlight("const value = 42", language, dark);
    expect(
      tokens
        ?.flat()
        .map((token) => token.content)
        .join(""),
    ).toBe("const value = 42");
    expect(tokens?.flat().some((token) => token.color)).toBe(true);
  }
});
test("unknown languages use the plain fallback", async () => {
  expect(await highlight("text", "unknown", false)).toBeNull();
});
