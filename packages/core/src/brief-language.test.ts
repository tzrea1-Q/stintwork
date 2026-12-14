// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { compileBrief, languageInstruction, stageCloseInstruction } from "./brief.js";
import { builtInWorkflows } from "./workflows.js";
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

test("focused check instructions cover implementation, fixes and reviews in both languages and trackers", () => {
  const github = {
    repository: "owner/repo",
    repositoryId: "R_1",
    parent: { number: 7, url: "https://github.com/owner/repo/issues/7", id: "I_7" },
    ticket: { number: 8, url: "https://github.com/owner/repo/issues/8", id: "I_8" },
    blockers: [],
    fetchedAt: "2026-12-01",
  };
  const implement = builtInWorkflows.feature.stages[3];
  const review = builtInWorkflows.feature.stages[4];
  const fix = { ...review, ...implement, id: review.id, name: review.name };
  for (const language of ["en", "zh-CN"] as const) {
    for (const tracker of [undefined, github]) {
      for (const stage of [implement, builtInWorkflows.bug.stages[1], fix, review]) {
        const prompt = compileBrief({
          files: createMemoryRepoFiles({}),
          workItem: { slug: "example", spec: null },
          ticket: { path: ".scratch/example/issues/01-example.md" },
          stage,
          language,
          github: tracker,
        }).prompt;
        expect(prompt).toContain(
          "Run the checks that cover your change (tests for changed modules, plus typecheck and lint when fast), and record what you ran.",
        );
        expect(prompt).toContain(
          "Stintwork runs the configured checks before re-review and at the Review gate; do not run the full test suite unless the ticket asks for it.",
        );
        expect(prompt).not.toContain("Keep the project checks green.");
        expect(prompt).toContain(languageInstruction(language));
      }
      for (const stage of [
        builtInWorkflows.feature.stages[0],
        builtInWorkflows.feature.stages[1],
        builtInWorkflows.feature.stages[2],
        builtInWorkflows.bug.stages[0],
        builtInWorkflows.feature.stages[5],
      ]) {
        const prompt = compileBrief({
          files: createMemoryRepoFiles({}),
          workItem: { slug: "example", spec: null },
          stage,
          language,
          github: tracker,
        }).prompt;
        expect(prompt).toContain("Keep the project checks green.");
        expect(prompt).not.toContain("Run the checks that cover your change");
      }
    }
  }
});
