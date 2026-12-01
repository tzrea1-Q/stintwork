// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { compileBrief, languageInstruction } from "./brief.js";
import { createMemoryRepoFiles } from "./work-items.js";

test("briefs default to English and preserve the selected language", () => {
  const input = {
    files: createMemoryRepoFiles({}),
    workItem: { slug: "example", spec: null },
    stage: { id: "clarify", name: "Clarify", column: "clarify", skill: null },
  } as Parameters<typeof compileBrief>[0];
  for (const language of ["en", "zh-CN"] as const) {
    const brief = compileBrief({ ...input, language });
    expect(brief.language).toBe(language);
    expect(brief.prompt).toContain(languageInstruction(language));
  }
  expect(compileBrief(input).language).toBe("en");
  expect(languageInstruction("zh-CN")).toContain("Simplified Chinese");
  expect(languageInstruction("en")).toContain("project conventions");
});
