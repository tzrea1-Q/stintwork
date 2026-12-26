// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
  compareWorkItemBranch,
  compareWorkItemBranchSync,
  ensureWorktree,
  restoreWorktree,
  ticketWorktree,
  WorktreeRestoreRefusal,
} from "./index.js";
import { errorText } from "@stintwork/core";

const fixtures: string[] = [];
test("restoration refusals carry a localizable reason and path", () => {
  const refusal = new WorktreeRestoreRefusal("git.worktreeLocked", "/tmp/worktree");
  expect(errorText(refusal)).toMatchObject({
    code: "git.worktreeLocked",
    params: { path: "/tmp/worktree" },
  });
});
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function fixture() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "stintwork-git-")));
  fixtures.push(parent);
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "Fixture",
    ],
    { cwd: root },
  );
  return { root, parent };
}

test("creates a sibling worktree and branch from HEAD and reuses it without discarding work", async () => {
  const { root, parent } = await fixture();
  const worktree = await ensureWorktree(root, "first-stint");
  expect(worktree).toEqual({
    path: join(parent, "project-worktrees/first-stint"),
    branch: "stintwork/first-stint",
  });
  expect(
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: worktree.path, encoding: "utf8" }),
  ).toEqual(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }));
  await writeFile(join(worktree.path, "uncommitted.txt"), "Keep this");
  expect(await ensureWorktree(root, "first-stint")).toEqual(worktree);
  expect(await readFile(join(worktree.path, "uncommitted.txt"), "utf8")).toBe("Keep this");
});

test.each(["../escape", ".", "bad..ref", "/absolute", "-option", "nested/item"])(
  "rejects unsafe slug %s without creating a branch",
  async (slug) => {
    const { root } = await fixture();
    await expect(ensureWorktree(root, slug)).rejects.toThrow();
    expect(
      execFileSync("git", ["branch", "--format=%(refname:short)"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
    ).toBe("main");
  },
);

test("does not reuse an existing worktree switched to the wrong branch", async () => {
  const { root } = await fixture();
  const worktree = await ensureWorktree(root, "first");
  execFileSync("git", ["switch", "--quiet", "-c", "different"], { cwd: worktree.path });
  await expect(ensureWorktree(root, "first")).rejects.toThrow("different branch");
});

test("restores an existing branch while the repository HEAD is detached", async () => {
  const { root } = await fixture();
  const tree = await ensureWorktree(root, "first");
  execFileSync("git", ["worktree", "remove", tree.path], { cwd: root });
  execFileSync("git", ["checkout", "--quiet", "--detach"], { cwd: root });
  await expect(restoreWorktree(root, "first")).resolves.toEqual(tree);
  expect(
    execFileSync("git", ["branch", "--show-current"], { cwd: tree.path, encoding: "utf8" }).trim(),
  ).toBe(tree.branch);
});

test("an unborn HEAD does not create a worktree or branch", async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "stintwork-unborn-")));
  fixtures.push(parent);
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  await expect(ensureWorktree(root, "first")).rejects.toThrow();
  expect(execFileSync("git", ["branch", "--list"], { cwd: root, encoding: "utf8" }).trim()).toBe(
    "",
  );
  await expect(lstat(join(parent, "project-worktrees", "first"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("compares a branch's own commits and commits behind main", async () => {
  const { root } = await fixture();
  const worktree = await ensureWorktree(root, "first");
  const commit = (cwd: string) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "--quiet",
        "--allow-empty",
        "-m",
        `Advance ${cwd}`,
      ],
      { cwd },
    );
  const head = (cwd: string) =>
    execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim();
  commit(root);
  expect(await compareWorkItemBranch(root, head(worktree.path), head(root))).toEqual({
    ownCommits: 0,
    behind: 1,
  });
  commit(worktree.path);
  expect(compareWorkItemBranchSync(root, head(worktree.path), head(root))).toEqual({
    ownCommits: 1,
    behind: 1,
  });
  expect(await compareWorkItemBranch(root, head(worktree.path), head(root))).toEqual({
    ownCommits: 1,
    behind: 1,
  });
  await expect(compareWorkItemBranch(root, "--all", head(root))).rejects.toThrow();
});

test.each(["removed", "deleted"])(
  "recreates an ancestor branch after its worktree is %s",
  async (kind) => {
    const { root } = await fixture();
    const tree = await ensureWorktree(root, "first");
    if (kind === "removed") execFileSync("git", ["worktree", "remove", tree.path], { cwd: root });
    else await rm(tree.path, { recursive: true });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "--allow-empty",
        "-m",
        "main",
      ],
      { cwd: root },
    );
    await ensureWorktree(root, "first");
    const git = (args: string[], cwd = root) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    expect(git(["rev-parse", "HEAD"], tree.path)).toBe(git(["rev-parse", "HEAD"]));
    expect(git(["config", "branch.stintwork/first.stintwork-base"])).toBe(
      git(["rev-parse", "HEAD"]),
    );
  },
);

test("requires explicit restoration of a branch with its own commit", async () => {
  const { root } = await fixture();
  const tree = await ensureWorktree(root, "first");
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "own",
    ],
    { cwd: tree.path },
  );
  const tip = execFileSync("git", ["rev-parse", "HEAD"], { cwd: tree.path, encoding: "utf8" });
  execFileSync("git", ["worktree", "remove", tree.path], { cwd: root });
  await expect(ensureWorktree(root, "first")).rejects.toMatchObject({
    code: "git.worktreeRestoreRequired",
  });
  await Promise.all([restoreWorktree(root, "first"), restoreWorktree(root, "first")]);
  expect(execFileSync("git", ["rev-parse", "HEAD"], { cwd: tree.path, encoding: "utf8" })).toBe(
    tip,
  );
});

test("restoring the main worktree preserves parallel ticket branches and the recorded base", async () => {
  const { root } = await fixture();
  const tree = await ensureWorktree(root, "first");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const base = git(root, "config", "branch.stintwork/first.stintwork-base");
  git(
    tree.path,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-m",
    "work",
  );
  const parallel = ticketWorktree(tree.path, "first", 1, "11111111-1111-1111-1111-111111111111");
  const ticket = parallel.path;
  git(root, "worktree", "add", "-b", parallel.branch, ticket, tree.branch);
  git(
    ticket,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-m",
    "ticket",
  );
  const ticketHead = git(ticket, "rev-parse", "HEAD");
  const head = git(tree.path, "rev-parse", "HEAD");
  git(root, "worktree", "remove", tree.path);
  await restoreWorktree(root, "first");
  expect(git(tree.path, "rev-parse", "HEAD")).toBe(head);
  expect(git(root, "config", "branch.stintwork/first.stintwork-base")).toBe(base);
  expect(git(ticket, "rev-parse", "HEAD")).toBe(ticketHead);
  expect(git(root, "rev-parse", parallel.branch)).toBe(ticketHead);
});

test.each(["directory", "symlink", "locked", "other worktree"])(
  "restore refuses %s without changing the branch or obstruction",
  async (kind) => {
    const { root, parent } = await fixture();
    const tree = await ensureWorktree(root, "first");
    const tip = execFileSync("git", ["rev-parse", tree.branch], { cwd: root, encoding: "utf8" });
    if (kind === "locked") {
      execFileSync("git", ["worktree", "lock", tree.path], { cwd: root });
      await rm(tree.path, { recursive: true });
    } else {
      execFileSync("git", ["worktree", "remove", tree.path], { cwd: root });
      if (kind === "directory") {
        await mkdir(tree.path);
        await writeFile(join(tree.path, "keep"), "keep");
      } else if (kind === "symlink") {
        await symlink(root, tree.path);
      } else {
        execFileSync("git", ["worktree", "add", join(parent, "other"), tree.branch], { cwd: root });
      }
    }
    const registrations = execFileSync("git", ["worktree", "list", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    });
    await expect(restoreWorktree(root, "first")).rejects.toMatchObject({
      code:
        kind === "locked"
          ? "git.worktreeLocked"
          : kind === "other worktree"
            ? "git.worktreeCheckedOut"
            : "git.worktreePathOccupied",
    });
    expect(execFileSync("git", ["rev-parse", tree.branch], { cwd: root, encoding: "utf8" })).toBe(
      tip,
    );
    expect(
      execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" }),
    ).toBe(registrations);
    if (kind === "directory") expect(await readFile(join(tree.path, "keep"), "utf8")).toBe("keep");
  },
);

test("a recreated directory at a stale registration is not reused or removed", async () => {
  const { root } = await fixture();
  const tree = await ensureWorktree(root, "first");
  await rm(tree.path, { recursive: true });
  await mkdir(tree.path);
  await writeFile(join(tree.path, "keep"), "keep");
  await expect(ensureWorktree(root, "first")).rejects.toMatchObject({
    code: "git.worktreePathOccupied",
    path: tree.path,
  });
  await expect(restoreWorktree(root, "first")).rejects.toMatchObject({
    code: "git.worktreePathOccupied",
    path: tree.path,
  });
  expect(await readFile(join(tree.path, "keep"), "utf8")).toBe("keep");
});

test.each(["add", "partial-add", "config"])(
  "restores the stale registration and branch if %s fails",
  async (failure) => {
    const { root, parent } = await fixture();
    const tree = await ensureWorktree(root, "first");
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    const original = git(["rev-parse", tree.branch]);
    const base = git(["config", "branch.stintwork/first.stintwork-base"]);
    await rm(tree.path, { recursive: true });
    git([
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "advance",
    ]);
    const binary = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(parent, "bin");
    await mkdir(bin);
    const shim = join(bin, "git");
    await writeFile(
      shim,
      '#!/bin/sh\nif [ "$1" = "worktree" ] && [ "$2" = "add" ] && [ "$FAIL_STEP" = "add" ]; then exit 1; fi\nif [ "$1" = "worktree" ] && [ "$2" = "add" ] && [ "$FAIL_STEP" = "partial-add" ]; then "$REAL_GIT" "$@" || exit $?; exit 1; fi\nif [ "$1" = "config" ] && [ "$FAIL_STEP" = "config" ]; then exit 1; fi\nexec "$REAL_GIT" "$@"\n',
    );
    await chmod(shim, 0o755);
    const previousPath = process.env.PATH;
    process.env.PATH = `${bin}:${previousPath}`;
    process.env.REAL_GIT = binary;
    process.env.FAIL_STEP = failure;
    try {
      await expect(ensureWorktree(root, "first")).rejects.toThrow();
    } finally {
      process.env.PATH = previousPath;
      delete process.env.REAL_GIT;
      delete process.env.FAIL_STEP;
    }
    expect(git(["rev-parse", tree.branch])).toBe(original);
    expect(git(["config", "branch.stintwork/first.stintwork-base"])).toBe(base);
    expect(git(["worktree", "list", "--porcelain"])).toContain(`worktree ${tree.path}`);
  },
);
