// SPDX-License-Identifier: Apache-2.0
export {
  prepareTicketResolution,
  ticketMergeIndex,
  readConflictMerge,
  readConflictMergeSync,
  beginConflictMerge,
  discardConflictMerge,
} from "./conflict-merge.js";
import { CoreTextError, type CoreTextMessage } from "@stintwork/core";
export {
  scanRiskyPaths,
  committedRiskyPaths,
  branchRiskyPaths,
  branchRiskyPathsAsync,
  type RiskyPath,
} from "./risky-paths.js";
export {
  checkWorkItemCreation,
  commitWorkItemCreation,
  WorkItemCreationRefusal,
} from "./create-work-item.js";
import { execFile } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

export {
  changedSince,
  commitStintworkSetup,
  commitWithIdentity,
  createCheckpoint,
  type CheckpointWarning,
} from "./checkpoints.js";
export { commitRoadmap, RoadmapWriteRefusal } from "./roadmap.js";
export {
  checkWorkflowCustomisation,
  commitWorkflowCustomisation,
  WorkflowCustomisationRefusal,
} from "./customise-workflow.js";
export {
  listWorkItemWorktrees,
  listWorkItemWorktreesAsync,
  worktreeExists,
  compareWorkItemBranch,
  compareWorkItemBranchSync,
  workItemBaseCommit,
  workItemBaseCommitAsync,
  workItemFilesDiverged,
  workItemFilesDivergedAsync,
} from "./worktrees.js";
export { installWorktreeDependencies, worktreeGitDirectories } from "./worktree-readiness.js";
export {
  defaultMainBranch,
  workItemDiff,
  type WorkItemDiff,
  type DiffFile,
  type DiffHunk,
  type DiffLine,
} from "./work-item-diff.js";
export { checkpointChangedPaths, checkpointFileDiff, commitWorkItemReview } from "./review.js";
export {
  dryRunLocalMerge,
  mergeLocalWorkItem,
  LocalMergeRefusal,
  type LocalMergeReport,
} from "./local-merge.js";

const execute = promisify(execFile);

/**
 * `git worktree add` and `git config` take locks on files shared by the whole repository, so
 * concurrent stints on different work items must not create worktrees at the same time.
 */
const repoLocks = new Map<string, Promise<unknown>>();
export async function worktreePath(repoRoot: string, workItemSlug: string): Promise<string> {
  const root = await realpath(resolve(repoRoot));
  return join(dirname(root), `${basename(root)}-worktrees`, workItemSlug);
}

export async function withRepoLock<T>(repoRoot: string, task: () => Promise<T>): Promise<T> {
  const root = await realpath(repoRoot);
  const run = (repoLocks.get(root) ?? Promise.resolve()).catch(() => {}).then(task);
  repoLocks.set(root, run);
  return run;
}

export async function ensureWorktree(
  repoRoot: string,
  workItemSlug: string,
): Promise<{ path: string; branch: string }> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(workItemSlug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const root = await realpath(resolve(repoRoot));
  return withRepoLock(root, () => ensureWorktreeLocked(root, workItemSlug, false));
}

export class WorktreeRestoreRefusal extends CoreTextError {
  constructor(
    public readonly code:
      | "git.worktreeRestoreRequired"
      | "git.worktreePathOccupied"
      | "git.worktreeLocked"
      | "git.worktreeCheckedOut"
      | "git.worktreeBranchMissing",
    public readonly path: string,
  ) {
    super({ code, params: { path } } as CoreTextMessage);
    this.name = "WorktreeRestoreRefusal";
  }
}

export async function restoreWorktree(repoRoot: string, workItemSlug: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(workItemSlug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const root = await realpath(resolve(repoRoot));
  return withRepoLock(root, () => ensureWorktreeLocked(root, workItemSlug, true));
}

async function backupStaleRegistration(root: string, path: string) {
  const common = (
    await execute("git", ["rev-parse", "--git-common-dir"], { cwd: root })
  ).stdout.trim();
  const registrations = resolve(root, common, "worktrees");
  let registration: string | undefined;
  for (const name of await readdir(registrations)) {
    const candidate = join(registrations, name);
    const stat = await lstat(candidate);
    if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
    const gitdir = await readFile(join(candidate, "gitdir"), "utf8").catch(() => "");
    if (gitdir.trim() === join(path, ".git")) {
      if (registration) throw new Error("Multiple registrations for worktree");
      registration = candidate;
    }
  }
  if (!registration) throw new Error("Cannot locate stale worktree registration");
  const directory = await mkdtemp(join(tmpdir(), "stintwork-registration-"));
  const backup = join(directory, "registration");
  try {
    await cp(registration, backup, { recursive: true, errorOnExist: true, force: false });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    async restore() {
      try {
        await lstat(registration!);
        throw new Error("Worktree registration changed during rollback");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await cp(backup, registration!, { recursive: true, errorOnExist: true, force: false });
    },
    async discard() {
      await rm(directory, { recursive: true, force: true });
    },
  };
}

async function ensureWorktreeLocked(
  root: string,
  workItemSlug: string,
  restore: boolean,
): Promise<{ path: string; branch: string }> {
  const path = await worktreePath(root, workItemSlug);
  const branch = `stintwork/${workItemSlug}`;
  await execute("git", ["check-ref-format", `refs/heads/${branch}`], { cwd: root });
  const parentStat = await lstat(dirname(path)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (parentStat?.isSymbolicLink())
    throw new WorktreeRestoreRefusal("git.worktreePathOccupied", dirname(path));
  const { stdout } = await execute("git", ["worktree", "list", "--porcelain", "-z"], { cwd: root });
  const records = stdout.split("\0\0");
  const existing = records.find((record) => record.split("\0").includes(`worktree ${path}`));
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (existing) {
    const fields = existing.split("\0");
    if (!fields.includes(`branch refs/heads/${branch}`)) {
      throw new CoreTextError({ code: "git.worktreeMissing" });
    }
    if (stat?.isDirectory()) {
      try {
        const actual = (
          await execute("git", ["rev-parse", "--show-toplevel"], { cwd: path })
        ).stdout.trim();
        const current = (
          await execute("git", ["symbolic-ref", "--quiet", "HEAD"], { cwd: path })
        ).stdout.trim();
        if (
          (await realpath(actual)) === (await realpath(path)) &&
          current === `refs/heads/${branch}`
        )
          return { path, branch };
      } catch {
        // A newly created directory at the registered path is not the worktree.
      }
      throw new WorktreeRestoreRefusal("git.worktreePathOccupied", path);
    }
    if (stat) throw new WorktreeRestoreRefusal("git.worktreePathOccupied", path);
    if (fields.some((field) => field === "locked" || field.startsWith("locked ")))
      throw new WorktreeRestoreRefusal("git.worktreeLocked", path);
  }
  const other = records.find(
    (record) => record.split("\0").includes(`branch refs/heads/${branch}`) && record !== existing,
  );
  if (other)
    throw new WorktreeRestoreRefusal("git.worktreeCheckedOut", other.split("\0")[0].slice(9));
  if (stat) throw new WorktreeRestoreRefusal("git.worktreePathOccupied", path);
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  if ((await lstat(parent)).isSymbolicLink())
    throw new CoreTextError({ code: "git.worktreeSymlink" });
  const ref = `refs/heads/${branch}`;
  let tip: string | undefined;
  try {
    tip = (await execute("git", ["rev-parse", "--verify", ref], { cwd: root })).stdout.trim();
  } catch (error) {
    if ((error as { code?: number }).code !== 128) throw error;
  }
  const head = (await execute("git", ["rev-parse", "HEAD"], { cwd: root })).stdout.trim();
  if (restore && !tip) throw new WorktreeRestoreRefusal("git.worktreeBranchMissing", path);
  let moved = false;
  if (tip && !restore) {
    try {
      await execute("git", ["merge-base", "--is-ancestor", tip, head], { cwd: root });
    } catch (error) {
      if ((error as { code?: number }).code === 1)
        throw new WorktreeRestoreRefusal("git.worktreeRestoreRequired", path);
      throw error;
    }
  }
  const backup = existing ? await backupStaleRegistration(root, path) : undefined;
  if (existing) {
    try {
      await execute("git", ["worktree", "remove", "--force", path], { cwd: root });
    } catch (error) {
      await backup?.discard();
      throw error;
    }
  }
  try {
    if (tip && !restore) {
      await execute("git", ["update-ref", ref, head, tip], { cwd: root });
      moved = tip !== head;
    }
    await execute(
      "git",
      tip ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, head],
      { cwd: root },
    );
  } catch (error) {
    // Git can create the registration and checkout before reporting a failure.
    // Remove only a registration for this exact path and branch.
    const listed = (await execute("git", ["worktree", "list", "--porcelain", "-z"], { cwd: root }))
      .stdout;
    const partial = listed.split("\0\0").find((record) => {
      const fields = record.split("\0");
      return fields.includes(`worktree ${path}`) && fields.includes(`branch ${ref}`);
    });
    if (partial) await execute("git", ["worktree", "remove", path], { cwd: root });
    if (moved) await execute("git", ["update-ref", ref, tip!, head], { cwd: root });
    if (!tip && partial) await execute("git", ["update-ref", "-d", ref, head], { cwd: root });
    if (backup) {
      await backup.restore();
      await backup.discard();
    }
    throw error;
  }
  if (restore && tip) {
    await backup?.discard();
    return { path, branch };
  }
  try {
    await execute("git", ["config", "--local", `branch.${branch}.stintwork-base`, head], {
      cwd: root,
    });
  } catch (error) {
    await execute("git", ["worktree", "remove", "--force", path], { cwd: root });
    if (moved) await execute("git", ["update-ref", ref, tip!, head], { cwd: root });
    if (!tip) await execute("git", ["update-ref", "-d", ref, head], { cwd: root });
    if (backup) {
      await backup.restore();
      await backup.discard();
    }
    throw error;
  }
  await backup?.discard();
  return { path, branch };
}
export { cleanupMergedWorkItem, updateMainAfterPullRequest } from "./local-merge.js";
export {
  assertBranch,
  assertTicketOwner,
  createTicketWorktree,
  cleanupMergedTicket,
  ticketBase,
  mergeTicket,
  TicketMergeError,
  verifyTicketMerge,
  ticketWorktree,
} from "./ticket-worktree.js";
