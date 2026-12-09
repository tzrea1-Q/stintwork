// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  discardCloseProgress,
  readCloseProgress,
  writeCloseProgress,
  type CloseProgress,
} from "./close-stage-progress.js";

test("close progress is atomically replaced, validated, and can be discarded", () => {
  const root = mkdtempSync(join(tmpdir(), "close-progress-"));
  try {
    const progress: CloseProgress = {
      workItem: "first",
      stage: "clarify",
      stintId: "s1",
      previewHashes: { "GLOSSARY.md": "a".repeat(64) },
      decisions: { "GLOSSARY.md": "accept" },
      unresolvedConfirmed: false,
      steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({
        id: id as CloseProgress["steps"][number]["id"],
        status: "pending",
      })),
      startedAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    };
    expect(readCloseProgress(root, "first")).toBeUndefined();
    writeCloseProgress(root, progress);
    expect(readCloseProgress(root, "first")).toEqual(progress);
    progress.steps[0].status = "done";
    writeCloseProgress(root, progress);
    expect(readCloseProgress(root, "first")?.steps[0].status).toBe("done");
    expect(readFileSync(join(root, ".stintwork/local/.gitignore"), "utf8")).toBe("*\n");
    discardCloseProgress(root, "first");
    expect(readCloseProgress(root, "first")).toBeUndefined();
    symlinkSync(join(root, "other"), join(root, ".stintwork/local/close-stage/first.json"));
    expect(() => writeCloseProgress(root, progress)).toThrow();
    expect(() => readCloseProgress(root, "first")).toThrow();
    expect(() => discardCloseProgress(root, "first")).toThrow();
    expect(() => writeCloseProgress(root, { ...progress, workItem: "../outside" })).toThrow();
    writeFileSync(join(root, "other"), "untouched");
    expect(readFileSync(join(root, "other"), "utf8")).toBe("untouched");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
