// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
  beginConflictMerge,
  committedRiskyPaths,
  createCheckpoint,
  discardConflictMerge,
  prepareTicketResolution,
  ticketMergeIndex,
  readConflictMerge,
} from "./index.js";

const dirs: string[] = [];
const stint = { id: "one", workItem: "work", ticket: null, status: "finished" };
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "conflict-merge-"));
  dirs.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.invalid");
  await writeFile(join(root, "file"), "base\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "base");
  const base = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-qb", "main-side");
  await writeFile(join(root, "file"), "main\n");
  await writeFile(join(root, "large"), "a".repeat(1024 * 1024 + 1));
  git(root, "add", ".");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "-qb", "work", base);
  await writeFile(join(root, "file"), "work\n");
  git(root, "commit", "-qam", "work");
  return { root, main, before: git(root, "rev-parse", "HEAD") };
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
test("resolve and checkpoint a merge, retaining a large file from main", async () => {
  const { root, main, before } = await fixture();
  expect(await beginConflictMerge(root, main)).toEqual({ mainCommit: main, unresolved: ["file"] });
  expect(await beginConflictMerge(root, main)).toEqual({ mainCommit: main, unresolved: ["file"] });
  await expect(createCheckpoint(root, stint)).rejects.toMatchObject({
    message: expect.stringContaining("file"),
  });
  git(root, "add", "file");
  expect((await readConflictMerge(root))?.unresolved).toEqual(["file"]);
  await writeFile(join(root, "file"), "resolved\n");
  const warnings: unknown[] = [];
  const commit = await createCheckpoint(root, stint, (value) => warnings.push(...value));
  expect(git(root, "show", "-s", "--format=%P", commit)).toBe(`${before} ${main}`);
  expect(warnings).toEqual([]);
  expect(committedRiskyPaths(root, before)).toEqual([]);
  expect(await readFile(join(root, "large"), "utf8")).toHaveLength(1024 * 1024 + 1);
});
test("discard restores the previous state and refuses another commit", async () => {
  const { root, main, before } = await fixture();
  await beginConflictMerge(root, main);
  await expect(beginConflictMerge(root, before)).rejects.toThrow();
  await expect(discardConflictMerge(root, before)).rejects.toThrow();
  await discardConflictMerge(root, main);
  expect(await readConflictMerge(root)).toBeUndefined();
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
});
test("refuses dirty worktrees", async () => {
  const { root, main } = await fixture();
  await writeFile(join(root, "dirty"), "dirty");
  await expect(beginConflictMerge(root, main)).rejects.toThrow();
  expect(await readConflictMerge(root)).toBeUndefined();
});
test("keeps a partially resolved conflict unresolved", async () => {
  const { root, main } = await fixture();
  await beginConflictMerge(root, main);
  await writeFile(
    join(root, "file"),
    "resolved first\n<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n",
  );
  expect((await readConflictMerge(root))?.unresolved).toEqual(["file"]);
  await expect(createCheckpoint(root, stint)).rejects.toThrow();
});
test("retains warnings and leaves a large stint addition uncommitted", async () => {
  const { root, main } = await fixture();
  await beginConflictMerge(root, main);
  await writeFile(join(root, "file"), "resolved\n");
  await writeFile(join(root, "stint-large"), "x".repeat(1024 * 1024 + 1));
  const warnings: { path: string }[] = [];
  await createCheckpoint(root, stint, (value) => warnings.push(...value));
  expect(warnings.map((w) => w.path)).toEqual(["stint-large"]);
  expect(git(root, "status", "--porcelain")).toContain("stint-large");
});
test("unchanged binary conflicts remain unresolved until edited", async () => {
  const { root, main } = await fixture();
  await writeFile(join(root, "binary"), Buffer.from([0, 1]));
  git(root, "add", "binary");
  git(root, "commit", "-qm", "work binary");
  git(root, "checkout", "main-side");
  await writeFile(join(root, "binary"), Buffer.from([0, 2]));
  git(root, "add", "binary");
  git(root, "commit", "-qm", "main binary");
  const newMain = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "work");
  expect((await beginConflictMerge(root, newMain))?.unresolved).toEqual(["binary", "file"]);
  await writeFile(join(root, "binary"), Buffer.from([0, 3]));
  expect((await readConflictMerge(root))?.unresolved).toEqual(["file"]);
  expect(main).not.toBe(newMain);
});
test("add/add and delete/modify conflicts require resolution", async () => {
  const { root } = await fixture();
  await writeFile(join(root, "added"), "work addition\n");
  git(root, "add", "added");
  git(root, "rm", "file");
  git(root, "commit", "-qm", "work changes");
  git(root, "checkout", "main-side");
  await writeFile(join(root, "added"), "main addition\n");
  git(root, "add", "added");
  git(root, "commit", "-qm", "main addition");
  const target = git(root, "rev-parse", "HEAD");
  git(root, "checkout", "work");
  expect((await beginConflictMerge(root, target))?.unresolved).toEqual(["added", "file"]);
  await rm(join(root, "file"));
  await writeFile(join(root, "added"), "combined\n");
  expect((await readConflictMerge(root))?.unresolved).toEqual([]);
  await createCheckpoint(root, stint);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("discard leaves ignored files and directories untouched", async () => {
  const { root, main } = await fixture();
  await writeFile(join(root, ".gitignore"), ".env\nignored/\n");
  git(root, "add", ".gitignore");
  git(root, "commit", "-qm", "ignore files");
  await writeFile(join(root, ".env"), "before");
  await mkdir(join(root, "ignored"));
  await writeFile(join(root, "ignored", "keep"), "before");
  await beginConflictMerge(root, main);
  await writeFile(join(root, ".env"), "during");
  await writeFile(join(root, "ignored", "keep"), "during");
  await writeFile(join(root, "ignored", "new"), "new");
  await mkdir(join(root, "nested"));
  git(join(root, "nested"), "init", "-q");
  await discardConflictMerge(root, main);
  expect(await readFile(join(root, ".env"), "utf8")).toBe("during");
  expect(await readFile(join(root, "ignored", "keep"), "utf8")).toBe("during");
  expect(await readFile(join(root, "ignored", "new"), "utf8")).toBe("new");
  expect(git(join(root, "nested"), "rev-parse", "--is-inside-work-tree")).toBe("true");
});

test("merge metadata contains no copy of the worktree", async () => {
  const { root, main } = await fixture();
  await mkdir(join(root, "node_modules"));
  await writeFile(join(root, "node_modules", "large"), "ignored");
  await writeFile(join(root, ".git", "info", "exclude"), "node_modules/\n");
  await beginConflictMerge(root, main);
  const entries = await readdir(join(root, ".git"));
  expect(entries.filter((name) => name.startsWith("stintwork-conflict-merge"))).toEqual([
    "stintwork-conflict-merge.json",
  ]);
  const metadata = JSON.parse(
    await readFile(join(root, ".git", "stintwork-conflict-merge.json"), "utf8"),
  );
  expect(Object.keys(metadata).sort()).toEqual(["files", "headCommit", "mainCommit"]);
});

test.each(["quit", "staged", "parent"])(
  "a changed ticket merge is left intact (%s)",
  async (scenario) => {
    const { root, before, main } = await fixture();
    expect(() => git(root, "merge", "--no-commit", main)).toThrow();
    const index = await ticketMergeIndex(root, ["file"]);
    const resolution = await prepareTicketResolution(root, "work", before, main, ["file"], index);
    await writeFile(join(root, "file"), "combined\n");
    if (scenario === "quit") git(root, "merge", "--quit");
    if (scenario === "parent") await writeFile(join(root, ".git", "MERGE_HEAD"), `${before}\n`);
    if (scenario === "staged") {
      await writeFile(join(root, "other"), "unrelated");
      git(root, "add", "other");
      await expect(
        prepareTicketResolution(root, "work", before, main, ["file"], index),
      ).rejects.toThrow(/staged files/);
    }
    const status = git(root, "status", "--porcelain");
    await expect(
      createCheckpoint(root, { ...stint, ticket: 1 }, undefined, resolution),
    ).rejects.toThrow(/ticket merge/);
    expect(git(root, "status", "--porcelain")).toBe(status);
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    expect(await readFile(join(root, "file"), "utf8")).toBe("combined\n");
  },
);
