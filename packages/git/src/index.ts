// SPDX-License-Identifier: Apache-2.0
export {
  prepareTicketResolution,
  ticketMergeIndex,
  readConflictMerge,
  readConflictMergeSync,
  beginConflictMerge,
  discardConflictMerge,
} from "./conflict-merge.js";
import { CoreTextError } from "@stintwork/core";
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
import { lstat, mkdir, realpath } from "node:fs/promises";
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
  return withRepoLock(root, () => ensureWorktreeLocked(root, workItemSlug));
}

async function ensureWorktreeLocked(
  root: string,
  workItemSlug: string,
): Promise<{ path: string; branch: string }> {
  const path = await worktreePath(root, workItemSlug);
  const branch = `stintwork/${workItemSlug}`;
  await execute("git", ["check-ref-format", `refs/heads/${branch}`], { cwd: root });
  const { stdout } = await execute("git", ["worktree", "list", "--porcelain", "-z"], { cwd: root });
  const existing = stdout
    .split("\0\0")
    .find((record) => record.split("\0").includes(`worktree ${path}`));
  if (existing) {
    if (
      !existing.split("\0").includes(`branch refs/heads/${branch}`) ||
      !(await lstat(path)).isDirectory()
    ) {
      throw new CoreTextError({ code: "git.worktreeMissing" });
    }
    return { path, branch };
  }
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  if ((await lstat(parent)).isSymbolicLink())
    throw new CoreTextError({ code: "git.worktreeSymlink" });
  await execute("git", ["worktree", "add", "-b", branch, path, "HEAD"], { cwd: root });
  const { stdout: base } = await execute("git", ["rev-parse", "HEAD"], { cwd: path });
  await execute("git", ["config", "--local", `branch.${branch}.stintwork-base`, base.trim()], {
    cwd: root,
  });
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
