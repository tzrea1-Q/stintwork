// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { closeStageProposals } from "./close-stage-proposals.js";

test("preview matches checkpoint content, including committed and untracked memory changes", () => {
  const root = mkdtempSync(join(tmpdir(), "close-stage-proposals-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    writeFileSync(join(root, "GLOSSARY.md"), "before\n");
    git("add", ".");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, "GLOSSARY.md"), "committed\n");
    git("add", ".");
    git("commit", "-qm", "agent");
    writeFileSync(join(root, "GLOSSARY.md"), "uncommitted\n");
    mkdirSync(join(root, "docs/adr"), { recursive: true });
    writeFileSync(join(root, "docs/adr/new.md"), "new\n");
    writeFileSync(join(root, "unrelated"), "ignored\n");
    const preview = closeStageProposals(root, base);
    expect(preview.map(({ path, kind }) => [path, kind])).toEqual([
      ["GLOSSARY.md", "modified"],
      ["docs/adr/new.md", "added"],
    ]);
    git("add", ".");
    git("commit", "-qm", "checkpoint");
    const checkpoint = git("rev-parse", "HEAD");
    expect(closeStageProposals(root, base, checkpoint)).toEqual(preview);
    writeFileSync(join(root, "GLOSSARY.md"), "later\n");
    expect(closeStageProposals(root, base)[0].hash).not.toBe(preview[0].hash);
    expect(closeStageProposals(root, base, checkpoint)).toEqual(preview);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
