// SPDX-License-Identifier: Apache-2.0
import { CoreTextError } from "@stintwork/core";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

function git(root: string, args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 1000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
}
const execute = promisify(execFile);
export function worktreeExists(path: string): boolean {
  try {
    if (!lstatSync(path).isDirectory() || lstatSync(dirname(path)).isSymbolicLink()) return false;
    const dotGit = join(path, ".git");
    const stat = lstatSync(dotGit);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const link = readFileSync(dotGit, "utf8").trim();
    if (!link.startsWith("gitdir: ")) return false;
    const registration = resolve(path, link.slice(8));
    return (
      realpathSync(readFileSync(join(registration, "gitdir"), "utf8").trim()) ===
      realpathSync(dotGit)
    );
  } catch {
    return false;
  }
}
async function gitAsync(root: string, args: string[]) {
  return (
    await execute("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: 1000,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    })
  ).stdout;
}

/** Compare two inspected commit IDs without resolving moving refs a second time. */
function comparisonArgs(branchTip: string, mainHead: string): string[] {
  const commitId = /^(?:[a-f\d]{40}|[a-f\d]{64})$/i;
  if (!commitId.test(branchTip) || !commitId.test(mainHead))
    throw new CoreTextError({ code: "git.invalidBase" });
  return ["rev-list", "--left-right", "--count", `${mainHead}...${branchTip}`];
}

function comparisonResult(output: string) {
  const counts = output.trim().split(/\s+/).map(Number);
  if (counts.length !== 2 || counts.some((count) => !Number.isSafeInteger(count) || count < 0))
    throw new Error("Invalid Git branch comparison result.");
  return { behind: counts[0], ownCommits: counts[1] };
}

export function compareWorkItemBranchSync(root: string, branchTip: string, mainHead: string) {
  return comparisonResult(git(root, comparisonArgs(branchTip, mainHead)));
}

export async function compareWorkItemBranch(root: string, branchTip: string, mainHead: string) {
  return comparisonResult(await gitAsync(root, comparisonArgs(branchTip, mainHead)));
}

function parseWorktrees(repoRoot: string, commonDirectory: string, records: string) {
  const root = realpathSync(repoRoot);
  const parent = join(dirname(root), `${basename(root)}-worktrees`);
  const commonDir = resolve(root, commonDirectory.trim());
  const registryPath = join(commonDir, "worktrees");
  if (lstatSync(parent, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new CoreTextError({ code: "git.worktreeSymlink" });
  const worktrees = new Map<string, { path: string; branch: string }>();
  for (const record of records.split("\0\0")) {
    const fields = record.split("\0");
    const path = fields.find((field) => field.startsWith("worktree "))?.slice(9);
    const branch = fields.find((field) => field.startsWith("branch refs/heads/"))?.slice(18);
    const slug = branch?.startsWith("stintwork/") ? branch.slice(10) : undefined;
    if (
      path &&
      slug &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug) &&
      path === join(parent, slug) &&
      worktreeExists(path)
    )
      worktrees.set(slug, { path, branch: `stintwork/${slug}` });
  }
  return {
    worktrees,
    registryPath,
    gitPaths: ["config", "packed-refs", "refs/heads/stintwork", "logs/refs/heads/stintwork"].map(
      (path) => join(commonDir, path),
    ),
  };
}

export function listWorkItemWorktrees(repoRoot: string) {
  return parseWorktrees(
    repoRoot,
    git(repoRoot, ["rev-parse", "--git-common-dir"]),
    git(repoRoot, ["worktree", "list", "--porcelain", "-z"]),
  );
}

export async function listWorkItemWorktreesAsync(repoRoot: string) {
  const common = await gitAsync(repoRoot, ["rev-parse", "--git-common-dir"]);
  const records = await gitAsync(repoRoot, ["worktree", "list", "--porcelain", "-z"]);
  return parseWorktrees(repoRoot, common, records);
}

export async function workItemBaseCommitAsync(root: string, slug: string): Promise<string> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const branch = `stintwork/${slug}`;
  let base: string;
  try {
    base = (await gitAsync(root, ["config", "--get", `branch.${branch}.stintwork-base`])).trim();
  } catch (error) {
    if ((error as { code?: number }).code !== 1) throw error;
    base =
      (await gitAsync(root, ["reflog", "show", "--format=%H %gs", `refs/heads/${branch}`]))
        .trim()
        .split("\n")
        .reverse()
        .find((entry) => /^[a-f\d]+ branch: Created from /i.test(entry))
        ?.split(" ")[0] ?? "";
  }
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base))
    throw new Error("Cannot determine the worktree's creation base commit.");
  return base;
}

export async function workItemFilesDivergedAsync(
  root: string,
  slug: string,
  base: string,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base))
    throw new CoreTextError({ code: "git.invalidBase" });
  const scope = `.scratch/${slug}/`;
  try {
    await gitAsync(root, ["--literal-pathspecs", "diff", "--quiet", base, "--", scope]);
  } catch (error) {
    if ((error as { code?: number }).code !== 1) throw error;
    return true;
  }
  return (
    (await gitAsync(root, ["--literal-pathspecs", "ls-files", "--others", "-z", "--", scope])) !==
    ""
  );
}

/** New worktrees retain their creation base in Git config; older ones use the branch reflog. */
export function workItemBaseCommit(root: string, slug: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const branch = `stintwork/${slug}`;
  let base: string;
  try {
    base = git(root, ["config", "--get", `branch.${branch}.stintwork-base`]).trim();
  } catch (error) {
    if ((error as { status?: number }).status !== 1) throw error;
    base =
      git(root, ["reflog", "show", "--format=%H %gs", `refs/heads/${branch}`])
        .trim()
        .split("\n")
        .reverse()
        .find((entry) => /^[a-f\d]+ branch: Created from /i.test(entry))
        ?.split(" ")[0] ?? "";
  }
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base))
    throw new Error("Cannot determine the worktree's creation base commit.");
  return base;
}

export function workItemFilesDiverged(
  root: string,
  slug: string,
  base = workItemBaseCommit(root, slug),
): boolean {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug))
    throw new CoreTextError({ code: "git.invalidSlug" });
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base))
    throw new CoreTextError({ code: "git.invalidBase" });
  const scope = `.scratch/${slug}/`;
  try {
    git(root, ["--literal-pathspecs", "diff", "--quiet", base, "--", scope]);
  } catch (error) {
    if ((error as { status?: number }).status !== 1) throw error;
    return true;
  }
  return git(root, ["--literal-pathspecs", "ls-files", "--others", "-z", "--", scope]) !== "";
}
