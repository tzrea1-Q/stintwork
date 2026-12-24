// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workflowGate } from "@stintwork/core";
import { commitStintworkSetup } from "@stintwork/git";
import { afterEach, expect, test } from "vitest";
import { validateGithubIdentities } from "./github-discovery.js";
import { createNodeRepoFiles } from "./repo-files.js";
import { saveGithubWorkflow, saveWorkItemWorkflow } from "./workflow-writes.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function repo() {
  const root = mkdtempSync(join(tmpdir(), "github-workflow-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", root]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--allow-empty",
    "-qm",
    "initial",
  ]);
  return root;
}
const item = {
  id: "I_1",
  number: 1,
  title: "Parent",
  url: "https://github.com/Example/Project/issues/1",
  complete: true,
};
const discovery = {
  repository: "Example/Project",
  repositoryId: "R_1",
  items: [item],
  scanned: 1,
  cursor: null,
  complete: true,
  pages: [],
  warnings: [],
};
test("commits GitHub workflow and review decisions together", async () => {
  const root = repo();
  execFileSync("git", ["-C", root, "checkout", "-qb", "stintwork/github-1"]);
  await saveGithubWorkflow(
    root,
    discovery,
    item,
    "feature",
    "spec",
    (text) => `${text}extra: true\n`,
    "Approve review",
    false,
    () => "decisions:\n  - id: test\n    status: follow-up\n",
  );
  const paths = execFileSync("git", ["-C", root, "show", "--format=", "--name-only", "HEAD"], {
    encoding: "utf8",
  });
  expect(paths).toContain(".scratch/github-1/review.yaml");
  expect(paths).toContain(".stintwork/github/example/project/1/workflow.yaml");
  expect(readFileSync(join(root, ".scratch/github-1/review.yaml"), "utf8")).toContain("follow-up");
});
test("creates and commits an identity that can be revalidated", async () => {
  const root = repo();
  const commit = await saveGithubWorkflow(root, discovery, item, "feature", "spec");
  expect(commit).toMatch(/^[a-f0-9]{40,64}$/);
  const path = ".stintwork/github/example/project/1/workflow.yaml";
  expect(execFileSync("git", ["-C", root, "show", `HEAD:${path}`], { encoding: "utf8" })).toBe(
    readFileSync(join(root, path), "utf8"),
  );
  expect(validateGithubIdentities(createNodeRepoFiles(root), discovery).items[0].bound).toBe(true);
});

test.each(["staged", "unstaged", "partially staged"])(
  "refuses a %s workflow without changing the file or index",
  async (kind) => {
    const root = repo();
    const path = ".stintwork/github/example/project/1/workflow.yaml";
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    await saveGithubWorkflow(root, discovery, item, "feature", "spec");
    const file = join(root, path);
    const clean = readFileSync(file, "utf8");
    if (kind !== "unstaged") {
      writeFileSync(file, `${clean}staged: true\n`);
      git("add", "--", path);
    }
    if (kind !== "staged") writeFileSync(file, `${readFileSync(file, "utf8")}dirty: true\n`);
    const before = readFileSync(file);
    const index = git("ls-files", "--stage", "--", path);
    const head = git("rev-parse", "HEAD");
    await expect(
      saveGithubWorkflow(
        root,
        discovery,
        item,
        "feature",
        "spec",
        (text) => `${text}extra: true\n`,
      ),
    ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
    expect(readFileSync(file)).toEqual(before);
    expect(git("ls-files", "--stage", "--", path)).toBe(index);
    expect(git("rev-parse", "HEAD")).toBe(head);
  },
);

test("updates a clean existing workflow", async () => {
  const root = repo();
  await saveGithubWorkflow(root, discovery, item, "feature", "spec");
  expect(
    await saveGithubWorkflow(
      root,
      discovery,
      item,
      "feature",
      "spec",
      (text) => `${text}extra: true\n`,
    ),
  ).toBeTruthy();
  expect(
    readFileSync(join(root, ".stintwork/github/example/project/1/workflow.yaml"), "utf8"),
  ).toContain("extra: true");
});

test("refuses an untracked existing workflow without changing it", async () => {
  const root = repo();
  const path = ".stintwork/github/example/project/1/workflow.yaml";
  mkdirSync(join(root, ".stintwork/github/example/project/1"), { recursive: true });
  const original = "workflow: feature\nstage: spec\n";
  writeFileSync(join(root, path), original);
  const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" });
  await expect(
    saveGithubWorkflow(root, discovery, item, "feature", "spec", (text) => `${text}extra: true\n`),
  ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
  expect(readFileSync(join(root, path), "utf8")).toBe(original);
  expect(execFileSync("git", ["-C", root, "ls-files", "--", path], { encoding: "utf8" })).toBe("");
  expect(execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" })).toBe(head);
});

test("creates the identity and approval in one commit, and rolls back a failed update", async () => {
  const root = repo();
  const path = ".stintwork/github/example/project/1/workflow.yaml";
  const approval = (text: string) =>
    `${text}stages:\n  spec:\n    approved:\n      by: Developer\n`;
  await saveGithubWorkflow(root, discovery, item, "feature", "spec", approval, "Approve spec");
  const initial = readFileSync(join(root, path), "utf8");
  expect(initial).toContain("approved:");
  expect(
    execFileSync("git", ["-C", root, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim(),
  ).toBe("2");
  writeFileSync(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await expect(
    saveGithubWorkflow(
      root,
      discovery,
      item,
      "feature",
      "spec",
      (text) => `${text}extra: true\n`,
      "Update",
    ),
  ).rejects.toThrow();
  expect(readFileSync(join(root, path), "utf8")).toBe(initial);
  expect(
    execFileSync("git", ["-C", root, "diff", "--cached", "--name-only"], { encoding: "utf8" }),
  ).toBe("");
});

test("refuses unsafe paths and identity changes", async () => {
  const root = repo();
  for (const repository of ["../repo", "-bad/repo", "owner/..", "owner/x/y"]) {
    await expect(
      saveGithubWorkflow(
        root,
        { ...discovery, repository },
        { ...item, url: `https://github.com/${repository}/issues/1` },
        "feature",
        "spec",
      ),
    ).rejects.toThrow();
  }
  await expect(
    saveGithubWorkflow(root, discovery, { ...item, number: 0 }, "feature", "spec"),
  ).rejects.toThrow();
  await saveGithubWorkflow(root, discovery, item, "feature", "spec");
  await expect(
    saveGithubWorkflow(root, discovery, { ...item, id: "I_changed" }, "feature", "spec"),
  ).rejects.toThrow();
});

test("refuses symlinks and invalid YAML", async () => {
  const root = repo();
  mkdirSync(join(root, ".stintwork"));
  symlinkSync(tmpdir(), join(root, ".stintwork/github"));
  await expect(saveGithubWorkflow(root, discovery, item, "feature", "spec")).rejects.toThrow();
  rmSync(join(root, ".stintwork/github"));
  const dir = join(root, ".stintwork/github/example/project/1");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "workflow.yaml"), "github: [\n");
  await expect(saveGithubWorkflow(root, discovery, item, "feature", "spec")).rejects.toThrow();
});

test("serializes concurrent creates and rolls back a failed commit", async () => {
  const root = repo();
  const results = await Promise.all([
    saveGithubWorkflow(root, discovery, item, "feature", "spec"),
    saveGithubWorkflow(root, discovery, item, "feature", "spec"),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(
    execFileSync("git", ["-C", root, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim(),
  ).toBe("2");
  const other = repo();
  const hook = join(other, ".git/hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await expect(saveGithubWorkflow(other, discovery, item, "feature", "spec")).rejects.toThrow();
  expect(() =>
    readFileSync(join(other, ".stintwork/github/example/project/1/workflow.yaml")),
  ).toThrow();
  expect(
    execFileSync("git", ["-C", other, "diff", "--cached", "--name-only"], { encoding: "utf8" }),
  ).toBe("");
});

test("local workflow bytes are unchanged and unrelated setup paths remain forbidden", async () => {
  const root = repo();
  mkdirSync(join(root, ".scratch/local"), { recursive: true });
  const bytes = "workflow: feature\nstage: spec\nstages:\n  spec:\n    agent: codex\n";
  await saveWorkItemWorkflow(root, "local", () => bytes, "local setup");
  expect(readFileSync(join(root, ".scratch/local/workflow.yaml"), "utf8")).toBe(bytes);
  expect(
    execFileSync("git", ["-C", root, "show", "HEAD:.scratch/local/workflow.yaml"], {
      encoding: "utf8",
    }),
  ).toBe(bytes);
  for (const path of [
    ".stintwork/github/owner/../1/workflow.yaml",
    ".stintwork/github/owner/repo/1/other.yaml",
    ".stintwork/github/owner/repo/01/workflow.yaml",
  ]) {
    await expect(commitStintworkSetup(root, "github-1", [path])).rejects.toThrow();
  }
});

test("accepts a merged record and refuses an unresolved index conflict", async () => {
  const root = repo();
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const path = ".stintwork/github/example/project/1/workflow.yaml";
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  const main = git("branch", "--show-current");
  git("checkout", "-qb", "topic");
  await saveGithubWorkflow(root, discovery, item, "feature", "spec");
  const recorded = readFileSync(join(root, path), "utf8");
  git("checkout", "-q", main);
  git("merge", "--ff-only", "topic");
  expect(await saveGithubWorkflow(root, discovery, item, "feature", "spec")).toBeNull();
  expect(readFileSync(join(root, path), "utf8")).toBe(recorded);
  const hash = git("rev-parse", `HEAD:${path}`);
  execFileSync("git", ["-C", root, "update-index", "--index-info"], {
    input: `0 ${"0".repeat(hash.length)}\t${path}\n100644 ${hash} 1\t${path}\n100644 ${hash} 2\t${path}\n100644 ${hash} 3\t${path}\n`,
  });
  await expect(
    saveGithubWorkflow(root, discovery, item, "feature", "spec", (text) => `${text}extra: true\n`),
  ).rejects.toThrow();
  expect(readFileSync(join(root, path), "utf8")).toBe(recorded);
  expect(git("ls-files", "-u", "--", path).split("\n")).toHaveLength(3);
});

test("local reapproval preserves the superseded approval in the workflow", async () => {
  const root = repo();
  mkdirSync(join(root, ".scratch/local"), { recursive: true });
  const path = join(root, ".scratch/local/workflow.yaml");
  writeFileSync(path, "workflow: feature\nstage: spec\n");
  execFileSync("git", ["-C", root, "add", ".scratch/local/workflow.yaml"]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-qm",
    "workflow",
  ]);
  const operations = [
    ["spec", "approve", "2026-01-01T00:00:00Z", "a"],
    ["tickets", "reopen", "2026-01-02T00:00:00Z", "b"],
    ["spec", "approve", "2026-01-03T00:00:00Z", "c"],
  ] as const;
  for (const [stage, action, at, commit] of operations)
    await saveWorkItemWorkflow(
      root,
      "local",
      (text) =>
        workflowGate(text, { workflow: "feature", stage }, "spec", action, {
          by: "Test",
          at,
          commit,
        }),
      action,
    );
  expect(readFileSync(path, "utf8")).toBe(`workflow: feature
stage: tickets
stages:
  spec:
    approved:
      by: Test
      at: 2026-01-03T00:00:00Z
      commit: c
    reopened:
      by: Test
      at: 2026-01-02T00:00:00Z
      commit: b
    superseded:
      - approved:
          by: Test
          at: 2026-01-01T00:00:00Z
          commit: a
`);
});

for (const [name, kind] of [
  ["local write refuses a staged workflow edit without touching file or index", "staged"],
  ["local write refuses an unstaged workflow edit without touching file or index", "unstaged"],
  ["local write refuses a partially staged workflow and keeps its index state", "partial"],
  ["local write refuses an untracked existing workflow without changing it", "untracked"],
] as const) {
  test(name, async () => {
    const root = repo();
    const path = ".scratch/local/workflow.yaml";
    const file = join(root, path);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    mkdirSync(join(root, ".scratch/local"), { recursive: true });
    writeFileSync(join(root, ".scratch/local/spec.md"), "# Local\n");
    git("add", ".scratch/local/spec.md");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "directory");
    writeFileSync(file, "workflow: feature\nstage: spec\n");
    if (kind !== "untracked") {
      git("add", path);
      git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "workflow");
      if (kind !== "unstaged") {
        writeFileSync(file, "workflow: feature\nstage: spec\n# staged\n");
        git("add", path);
      }
      if (kind !== "staged") writeFileSync(file, `${readFileSync(file, "utf8")}# unstaged\n`);
    }
    const bytes = readFileSync(file);
    const index = git("ls-files", "--stage", "--", path);
    const blob = kind === "partial" ? git("show", `:${path}`) : undefined;
    const head = git("rev-parse", "HEAD");
    let called = false;
    await expect(
      saveWorkItemWorkflow(
        root,
        "local",
        (text) => {
          called = true;
          return `${text}changed: true\n`;
        },
        "update",
      ),
    ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
    expect(called).toBe(false);
    expect(readFileSync(file)).toEqual(bytes);
    expect(git("ls-files", "--stage", "--", path)).toBe(index);
    if (blob !== undefined) expect(git("show", `:${path}`)).toBe(blob);
    expect(git("rev-parse", "HEAD")).toBe(head);
  });
}

for (const [name, existing] of [
  ["local write commits a clean workflow", true],
  ["local write creates and commits a new workflow", false],
] as const) {
  test(name, async () => {
    const root = repo();
    const path = ".scratch/local/workflow.yaml";
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    mkdirSync(join(root, ".scratch/local"), { recursive: true });
    writeFileSync(join(root, ".scratch/local/spec.md"), "# Local\n");
    if (existing) writeFileSync(join(root, path), "workflow: feature\n");
    git("add", ".scratch/local");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture");
    const commit = await saveWorkItemWorkflow(
      root,
      "local",
      () => "workflow: feature\nstage: spec\n",
      "update",
    );
    expect(commit).toMatch(/^[a-f0-9]{40,64}$/);
    expect(git("show", `HEAD:${path}`)).toBe(readFileSync(join(root, path), "utf8"));
    expect(git("status", "--porcelain", "--", path)).toBe("");
  });
}

test("local write creates the first commit in a repository without commits", async () => {
  const root = mkdtempSync(join(tmpdir(), "unborn-workflow-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".scratch/local"), { recursive: true });
  const path = ".scratch/local/workflow.yaml";
  const text = "workflow: feature\nstage: spec\n";
  const commit = await saveWorkItemWorkflow(root, "local", () => text, "first workflow");
  expect(commit).toMatch(/^[a-f0-9]{40,64}$/);
  expect(execFileSync("git", ["-C", root, "show", `HEAD:${path}`], { encoding: "utf8" })).toBe(
    text,
  );
});

test("local write refuses a staged workflow in a repository without commits", async () => {
  const root = mkdtempSync(join(tmpdir(), "unborn-workflow-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".scratch/local"), { recursive: true });
  const path = ".scratch/local/workflow.yaml";
  const file = join(root, path);
  writeFileSync(file, "workflow: feature\nstage: spec\n");
  execFileSync("git", ["-C", root, "add", path]);
  const before = readFileSync(file);
  const index = execFileSync("git", ["-C", root, "ls-files", "--stage", "--", path]);
  await expect(
    saveWorkItemWorkflow(root, "local", () => "changed\n", "update"),
  ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
  expect(readFileSync(file)).toEqual(before);
  expect(execFileSync("git", ["-C", root, "ls-files", "--stage", "--", path])).toEqual(index);
  expect(() =>
    execFileSync("git", ["-C", root, "rev-parse", "--verify", "HEAD"], { stdio: "ignore" }),
  ).toThrow();
});

for (const [name, flag] of [
  ["local write refuses an assume-unchanged workflow edit", "--assume-unchanged"],
  ["local write refuses a skip-worktree workflow edit", "--skip-worktree"],
] as const) {
  test(name, async () => {
    const root = repo();
    const path = ".scratch/local/workflow.yaml";
    const file = join(root, path);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    mkdirSync(join(root, ".scratch/local"), { recursive: true });
    await saveWorkItemWorkflow(root, "local", () => "workflow: feature\nstage: spec\n", "initial");
    git("update-index", flag, "--", path);
    writeFileSync(file, "workflow: feature\nstage: spec\n# edited\n");
    const bytes = readFileSync(file);
    const index = git("ls-files", "--stage", "--", path);
    const flags = git("ls-files", "-v", "--", path);
    const head = git("rev-parse", "HEAD");
    await expect(
      saveWorkItemWorkflow(root, "local", () => "changed\n", "update"),
    ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
    expect(readFileSync(file)).toEqual(bytes);
    expect(git("ls-files", "--stage", "--", path)).toBe(index);
    expect(git("ls-files", "-v", "--", path)).toBe(flags);
    expect(git("rev-parse", "HEAD")).toBe(head);
  });
}

test("GitHub write refuses a skip-worktree workflow edit", async () => {
  const root = repo();
  const path = ".stintwork/github/example/project/1/workflow.yaml";
  const file = join(root, path);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
  await saveGithubWorkflow(root, discovery, item, "feature", "spec");
  git("update-index", "--skip-worktree", "--", path);
  writeFileSync(file, `${readFileSync(file, "utf8")}# edited\n`);
  const bytes = readFileSync(file);
  const index = git("ls-files", "--stage", "--", path);
  const flags = git("ls-files", "-v", "--", path);
  const head = git("rev-parse", "HEAD");
  await expect(
    saveGithubWorkflow(
      root,
      discovery,
      item,
      "feature",
      "spec",
      (text) => `${text}changed: true\n`,
    ),
  ).rejects.toMatchObject({ coreText: { code: "workflow.dirtyFile" } });
  expect(readFileSync(file)).toEqual(bytes);
  expect(git("ls-files", "--stage", "--", path)).toBe(index);
  expect(git("ls-files", "-v", "--", path)).toBe(flags);
  expect(git("rev-parse", "HEAD")).toBe(head);
});
