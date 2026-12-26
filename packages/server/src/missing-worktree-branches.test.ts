// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createMissingWorktreeBranches } from "./missing-worktree-branches.js";
import { createProjectServer } from "./index.js";
import { ensureWorktree } from "@stintwork/git";
import { hasRestoreHold, readStartIntent, writeStartIntent } from "./next-start.js";

test("comparison cache follows branch and main refs and supports async seeding", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-comparison-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "-q", "--initial-branch=main");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "base",
    );
    git("branch", "stintwork/item");
    const cache = createMissingWorktreeBranches(root);
    await cache.seed("item");
    expect(cache.read("item")).toEqual({ ownCommits: 0, behind: 0 });
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "main",
    );
    expect(cache.read("item")).toEqual({ ownCommits: 0, behind: 1 });
    git("branch", "-f", "stintwork/item", "HEAD");
    expect(cache.read("item")).toEqual({ ownCommits: 0, behind: 0 });
    git("branch", "-D", "stintwork/item");
    expect(cache.read("item")).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a branch already merged into HEAD has no commits of its own", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-merged-branch-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "-q", "--initial-branch=main");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "base",
    );
    git("switch", "-qc", "stintwork/item");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "work",
    );
    git("switch", "-q", "main");
    git("merge", "--ff-only", "stintwork/item");
    expect(createMissingWorktreeBranches(root).read("item")).toEqual({ ownCommits: 0, behind: 0 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a shipped item does not offer restoration even when its branch has extra commits", async () => {
  const parent = mkdtempSync(join(tmpdir(), "stintwork-shipped-tree-"));
  const root = join(parent, "project");
  mkdirSync(join(root, ".scratch", "first"), { recursive: true });
  mkdirSync(join(root, "web"));
  writeFileSync(join(root, "web", "index.html"), "test");
  writeFileSync(join(root, ".scratch", "first", "spec.md"), "# First\n");
  writeFileSync(
    join(root, ".scratch", "first", "workflow.yaml"),
    `workflow: feature\nstage: review\nmerged: {at: '2026-01-01T00:00:00Z', commit: ${"a".repeat(40)}}\n`,
  );
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" });
  git(root, "init", "-q", "--initial-branch=main");
  git(root, "add", ".");
  git(
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-qm",
    "base",
  );
  const tree = await ensureWorktree(root, "first");
  git(
    tree.path,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "extra",
  );
  git(root, "worktree", "remove", tree.path);
  const server = createProjectServer(root, join(root, "web"));
  try {
    const snapshot = await (await server.app.request("/api/project")).json();
    const item = snapshot.workItems.find((entry: { slug: string }) => entry.slug === "first");
    expect(item.merged).toBeTruthy();
    expect(item.missingWorktree).toBeUndefined();
  } finally {
    await server.stop();
    rmSync(parent, { recursive: true, force: true });
  }
});

test("cached comparisons do not start Git while the inspected commits are unchanged", async () => {
  const root = mkdtempSync(join(tmpdir(), "stintwork-comparison-trace-"));
  const trace = join(root, "trace.jsonl");
  const previous = process.env.GIT_TRACE2_EVENT;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  try {
    git("init", "-q", "--initial-branch=main");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "base",
    );
    git("branch", "stintwork/item");
    process.env.GIT_TRACE2_EVENT = trace;
    const cache = createMissingWorktreeBranches(root);
    await cache.seed("item");
    const count = () =>
      readFileSync(trace, "utf8")
        .split("\n")
        .filter((line) => line && JSON.parse(line).event === "start").length;
    const before = count();
    expect(cache.read("item")).toEqual({ ownCommits: 0, behind: 0 });
    await cache.seed("item");
    cache.read("item");
    expect(count()).toBe(before);
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "main",
    );
    const afterCommit = count();
    expect(cache.read("item")).toEqual({ ownCommits: 0, behind: 1 });
    expect(count()).toBe(afterCommit + 1);
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT;
    else process.env.GIT_TRACE2_EVENT = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

test.each([
  ["removed", "ready", false],
  ["deleted", "ready", false],
  ["removed", "close-pending", false],
  ["removed", "starting", false],
  ["removed", "uncertain", false],
  ["removed", "started", false],
  ["removed", "superseded", false],
  ["removed", "none", false],
  ["removed", "ready", true],
] as const)(
  "project snapshot exposes a %s worktree with %s intent (different stage: %s)",
  async (kind, state, differentStage) => {
    const parent = mkdtempSync(join(tmpdir(), "stintwork-missing-tree-"));
    const root = join(parent, "project");
    mkdirSync(join(root, ".scratch", "first"), { recursive: true });
    mkdirSync(join(root, "web"));
    writeFileSync(join(root, ".scratch", "first", "spec.md"), "# First\n");
    writeFileSync(join(root, "web", "index.html"), "test");
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" });
    git(root, "init", "-q", "--initial-branch=main");
    git(root, "add", ".");
    git(
      root,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "base",
    );
    const tree = await ensureWorktree(root, "first");
    git(
      tree.path,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "branch work",
    );
    if (kind === "removed") git(root, "worktree", "remove", tree.path);
    else rmSync(tree.path, { recursive: true });
    let server = createProjectServer(root, join(root, "web"));
    try {
      const snapshot = await (await server.app.request("/api/project")).json();
      expect(
        snapshot.workItems.find((item: { slug: string }) => item.slug === "first")?.missingWorktree,
      ).toEqual({ ownCommits: 1, behind: 0 });
      expect(
        snapshot.attentionItems.filter((item: { workItem: string }) => item.workItem === "first"),
      ).toEqual([]);
      const stage = snapshot.workItems.find(
        (item: { slug: string }) => item.slug === "first",
      ).stage;
      if (state !== "none")
        writeStartIntent(root, {
          workItem: "first",
          cause: { stage, commit: "abc" },
          targetStage: differentStage ? "other-stage" : stage,
          agent: "codex",
          settings: { permissionLevel: "ask" },
          startId: "start-1",
          state,
          ...(["started", "superseded"].includes(state) ? { stintId: "stint-1" } : {}),
          attempts:
            state === "starting" || state === "uncertain"
              ? [{ id: "attempt-1", marker: "stintwork-attempt-1" }]
              : [],
        });
      for (const path of [
        "/api/stints",
        "/api/work-items/first/next-start/retry",
        "/api/work-items/first/sequence/resume",
        "/api/work-items/first/close-stage",
        "/api/work-items/first/review-current",
        "/api/work-items/first/gates/clarify/approve",
        "/api/work-items/first/memory-proposals/decision",
        "/api/work-items/first/memory-proposals/group-decision",
        "/api/work-items/first/findings/decision",
        "/api/work-items/first/findings/send-back",
        "/api/work-items/first/ship/merge-local",
        "/api/work-items/first/mark-shipped",
        "/api/work-items/first/stages/clarify/agent",
        "/api/work-items/first/permission-level",
        "/api/work-items/first/checks",
      ]) {
        const response = await server.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ workItem: "first" }),
        });
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          reasonMessage: { code: "git.worktreeRestoreRequired" },
        });
      }
      await server.stop();
      server = createProjectServer(root, join(root, "web"));
      const missingAfterRestart = await (await server.app.request("/api/project")).json();
      expect(
        missingAfterRestart.workItems.find((entry: { slug: string }) => entry.slug === "first")
          .activeStint,
      ).toBeNull();
      expect(readStartIntent(root, "first")?.state).toBe(state === "none" ? undefined : state);
      const restore = () =>
        server.app.request("/api/work-items/first/restore-worktree", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
      const responses = await Promise.all([restore(), restore()]);
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      const restoredState =
        differentStage || state === "none"
          ? undefined
          : ["started", "superseded"].includes(state)
            ? state
            : "failed";
      expect(readStartIntent(root, "first")?.state).toBe(restoredState);
      if (state === "started" || state === "superseded")
        expect(readStartIntent(root, "first")?.ticketTrackerPaused).toBe(true);
      expect((await restore()).status).toBe(200);
      const after = await (await server.app.request("/api/project")).json();
      const item = after.workItems.find((entry: { slug: string }) => entry.slug === "first");
      expect(item.missingWorktree).toBeUndefined();
      expect(item.activeStint).toBeNull();
      await server.stop();
      server = createProjectServer(root, join(root, "web"));
      const restarted = await (await server.app.request("/api/project")).json();
      const afterRestart = restarted.workItems.find(
        (entry: { slug: string }) => entry.slug === "first",
      );
      expect(afterRestart.activeStint).toBeNull();
      expect(readStartIntent(root, "first")?.state).toBe(restoredState);
      expect(hasRestoreHold(root, "first")).toBe(true);
    } finally {
      await server.stop();
      rmSync(parent, { recursive: true, force: true });
    }
  },
);
