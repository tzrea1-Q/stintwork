// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { markdownBody, markdownSection, plainParagraph } from "./markdown-sections.js";

test("extracts sections while ignoring comments and fenced headings", () => {
  const text =
    "<!-- ## Solution -->\n```md\n## Solution\nwrong\n```\n## Solution\nUse **one** [thing](x).\n\nMore.\n## Other\nNo";
  expect(plainParagraph(markdownSection(text, "Solution"))).toBe("Use one thing.");
  expect(markdownSection(text, "Missing")).toBe("");
  expect(
    markdownBody("# 01 — Title\nStatus: ready\nBlocked by: none\n\n## What to build\nText"),
  ).toBe("## What to build\nText");
});
