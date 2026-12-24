// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Stint } from "@stintwork/core";
import { closeStageProposals, resolutionChanges } from "./close-stage-proposals.js";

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

test("merge resolutions exclude main and automatic merge content but include agent edits", () => {
  const root = mkdtempSync(join(tmpdir(), "merge-proposals-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const put = (name: string, text: string) => writeFileSync(join(root, "docs/adr", name), text);
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    mkdirSync(join(root, "docs/adr"), { recursive: true });
    for (const name of ["main.md", "auto.md", "resolve.md", "extra.md"])
      put(name, "one\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "common");
    git("checkout", "-qb", "work");
    for (const name of ["auto.md", "resolve.md", "extra.md"])
      put(name, "work\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "work");
    const base = git("rev-parse", "HEAD");
    git("checkout", "-q", "-");
    put("main.md", "main\n");
    for (const name of ["auto.md", "extra.md"]) put(name, "one\ntwo\nthree\nfour\nmain\n");
    put("resolve.md", "main\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "main");
    const mainCommit = git("rev-parse", "HEAD");
    git("checkout", "-q", "work");
    try {
      git("merge", "--no-commit", "--no-ff", mainCommit);
    } catch {}
    put("resolve.md", "resolved\ntwo\nthree\nfour\nfive\n");
    put("extra.md", "work\ntwo\nthree\nfour\nmain\nextra\n");
    const stint = { baseCommit: base, cause: { mergeConflicts: { mainCommit } } } as Stint;
    expect([...(resolutionChanges(root, stint) ?? [])].sort()).toEqual([
      "docs/adr/extra.md",
      "docs/adr/resolve.md",
    ]);
    git("add", ".");
    git("commit", "-qm", "resolved");
    stint.checkpointCommit = git("rev-parse", "HEAD");
    expect([...(resolutionChanges(root, stint) ?? [])].sort()).toEqual([
      "docs/adr/extra.md",
      "docs/adr/resolve.md",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
