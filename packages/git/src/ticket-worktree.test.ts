// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  cleanupMergedTicket,
  createTicketWorktree,
  ensureWorktree,
  mergeTicket,
  ticketWorktree,
} from "./index.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

test.each([
  ["clean", undefined],
  ["pending", "merge"],
  ["branch only", "branch"],
  ["ref locked", "branch"],
  ["second checkout", "ownership"],
  ["missing marker", "ownership"],
  ["reopened", "merge"],
  ["rewritten", "merge"],
  ["detached", "ownership"],
  ["other worktree", "ownership"],
  ["recreated branch", "ownership"],
  ["moved", "moved"],
  ["edited", "dirty"],
  ["staged", "dirty"],
  ["hidden edits", "dirty"],
  ["ignored", "ignored"],
  ["ignore changed", "ignored"],
  ["untracked", "untracked"],
  ["locked", "operation"],
] as const)(
  "ticket cleanup protects the original result and unrelated work (%s)",
  async (scenario, reason) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-cleanup-"));
    try {
      const root = join(parent, "project");
      git(parent, "init", "-q", "-b", "main", root);
      git(root, "config", "user.name", "Test");
      git(root, "config", "user.email", "test@example.invalid");
      await writeFile(join(root, "tracked"), "base");
      git(root, "add", ".");
      git(root, "commit", "-qm", "base");
      const baseCommit = git(root, "rev-parse", "HEAD");
      const item = await ensureWorktree(root, "first");
      const id = randomUUID();
      const worktree = ticketWorktree(item.path, "first", 1, id);
      const { path, branch } = worktree;
      await createTicketWorktree(item, worktree, baseCommit);
      const tracked = join(path, "tracked");
      const local = join(path, ".stintwork/local");
      await mkdir(local, { recursive: true });
      const ignore = join(local, ".gitignore");
      await writeFile(ignore, "*\n");
      await writeFile(tracked, "ticket");
      git(path, "commit", "-qam", "ticket");
      const checkpointCommit = git(path, "rev-parse", "HEAD");
      const commit = await mergeTicket(item, worktree, checkpointCommit, baseCommit);
      const stint = { id, workItem: "first", ticket: 1, worktree, baseCommit, checkpointCommit };
      const cleanup = () =>
        cleanupMergedTicket(
          root,
          stint,
          scenario === "pending"
            ? { state: "pending" }
            : { state: "verified", before: baseCommit, commit },
          () => scenario !== "reopened",
        );
      let file = tracked;
      switch (scenario) {
        case "ref locked":
          await writeFile(join(root, ".git/refs/heads", `${branch}.lock`), "busy");
          expect(await cleanup()).toBe(reason);
          await expect(lstat(path)).rejects.toMatchObject({ code: "ENOENT" });
          expect(git(root, "rev-parse", branch)).toBe(commit);
          return;
        case "branch only":
          // Simulate a restart after worktree removal and a new branch commit.
          git(root, "worktree", "remove", path);
          git(
            root,
            "branch",
            "-f",
            branch,
            git(root, "commit-tree", `${commit}^{tree}`, "-p", commit, "-m", "later"),
          );
          {
            const advanced = git(root, "rev-parse", branch);
            expect(await cleanup()).toBe(reason);
            expect(git(root, "rev-parse", branch)).toBe(advanced);
          }
          return;
        case "missing marker":
          await rm(join(git(path, "rev-parse", "--absolute-git-dir"), "stintwork-ticket"));
          break;
        case "second checkout":
          git(root, "worktree", "add", "--force", join(parent, "second"), branch);
          break;
        case "detached":
          git(path, "switch", "--detach");
          break;
        case "other worktree":
          git(root, "worktree", "remove", path);
          git(root, "worktree", "add", path, branch);
          break;
        case "recreated branch":
          git(path, "switch", "--detach");
          git(item.path, "branch", "-d", branch);
          git(path, "switch", "-c", branch);
          break;
        case "moved":
          git(path, "commit", "--allow-empty", "-qm", "later work");
          break;
        case "rewritten":
          git(item.path, "reset", "--hard", baseCommit);
          break;
        case "locked":
          git(root, "worktree", "lock", path);
          break;
        case "hidden edits":
        case "edited":
        case "staged":
        case "ignored":
        case "ignore changed":
        case "untracked":
          if (scenario === "hidden edits")
            git(path, "update-index", "--assume-unchanged", "tracked");
          if (scenario === "ignored") file = join(local, "keep");
          if (scenario === "ignore changed") file = ignore;
          if (scenario === "untracked") file = join(path, "keep");
          await writeFile(file, scenario === "ignore changed" ? "*\n# keep\n" : "keep");
          if (scenario === "staged") git(path, "add", "tracked");
          break;
      }
      const head = git(item.path, "rev-parse", "HEAD");
      const tip = git(path, "rev-parse", "HEAD");
      const content = await readFile(file);
      expect(await cleanup()).toBe(reason);
      if (scenario === "clean") {
        await expect(lstat(path)).rejects.toMatchObject({ code: "ENOENT" });
        expect(git(root, "branch", "--list", branch)).toBe("");
        expect(await cleanup()).toBeUndefined();
        // An unrelated clean checkout can reuse both names and even the same tip.
        git(root, "worktree", "add", "-b", branch, path, tip);
        expect(await cleanup()).toBe("ownership");
      }
      expect(await readFile(file)).toEqual(content);
      expect(git(root, "rev-parse", branch)).toBe(tip);
      expect(git(item.path, "rev-parse", "HEAD")).toBe(head);
      expect(git(root, "rev-parse", "HEAD")).toBe(baseCommit);
      expect(git(root, "status", "--porcelain")).toBe("");
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
