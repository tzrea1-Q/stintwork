// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { compileBrief, languageInstruction, stageCloseInstruction } from "./brief.js";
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
    expect(brief.prompt).toContain(stageCloseInstruction);
  }
  expect(compileBrief(input).language).toBe("en");
  expect(languageInstruction("zh-CN")).toContain("Simplified Chinese");
  expect(languageInstruction("en")).toContain("project conventions");
});

test("stage close instructions describe the developer action without directing them to controls", () => {
  expect(stageCloseInstruction).toContain("developer closes the stage");
  expect(stageCloseInstruction).toContain(
    "Never tell the developer to click buttons or name Stintwork controls",
  );
  expect(stageCloseInstruction).toContain("say so in one sentence and stop");
});
