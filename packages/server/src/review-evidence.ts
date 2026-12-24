// SPDX-License-Identifier: Apache-2.0
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import {
  isOwnRecordPath,
  deriveAttentionItems,
  type ProjectSnapshot,
  type Stint,
} from "@stintwork/core";
import { branchRiskyPaths, branchRiskyPathsAsync, checkpointChangedPaths } from "@stintwork/git";
import type { createChecks } from "./checks.js";
import { headIdentity, refIdentities } from "./git-identity.js";
import { createMemoryProposalReader } from "./memory-proposals.js";
import { readPullRequestChecks } from "./pull-requests.js";
import type { ProjectFilesReader } from "./work-item-files.js";

export function sameWork(
  worktree: string,
  item: { slug: string; github?: { repository: string; number: number } },
  from: string,
  to: string,
): boolean {
  if (from === to) return true;
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", from, to], {
      cwd: worktree,
      stdio: "ignore",
    });
    return checkpointChangedPaths(worktree, from, to).every((path) => isOwnRecordPath(item, path));
  } catch {
    return false;
  }
}

const changedPathsCache = new Map<string, string[]>();

export function readEvidenceChangedPaths(
  worktree: string,
  headCommit: string,
  commits: readonly string[],
): Record<string, string[] | null> {
  if (!commits.length) return {};
  const cacheable = headIdentity(worktree) !== undefined;
  return Object.fromEntries(
    [...new Set(commits)].map((commit) => {
      try {
        if (commit === headCommit) return [commit, []];
        const key = JSON.stringify([worktree, commit, headCommit]);
        const cached = cacheable ? changedPathsCache.get(key) : undefined;
        if (cached) return [commit, cached];
        const paths = checkpointChangedPaths(worktree, commit, headCommit);
        if (cacheable) {
          if (changedPathsCache.size >= 2048)
            changedPathsCache.delete(changedPathsCache.keys().next().value as string);
          changedPathsCache.set(key, paths);
        }
        return [commit, paths];
      } catch {
        return [commit, null];
      }
    }),
  );
}

export function createReviewEvidenceReader(root: string, checks: ReturnType<typeof createChecks>) {
  const readMemoryProposals = createMemoryProposalReader(root);
  const riskyCache = new Map<
    string,
    {
      key: string;
      paths: ReturnType<typeof branchRiskyPaths>;
      commits: Record<string, string | null>;
    }
  >();
  function commitForPath(branch: string, path: string) {
    try {
      return (
        execFileSync("git", ["log", "-1", "--format=%H", branch, "--", path], {
          cwd: root,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }).trim() || null
      );
    } catch {
      return null;
    }
  }
  async function commitsForPaths(branch: string, paths: ReturnType<typeof branchRiskyPaths>) {
    return Object.fromEntries(
      await Promise.all(
        paths.map(async ({ path }) => {
          try {
            const { stdout } = await promisify(execFile)(
              "git",
              ["log", "-1", "--format=%H", branch, "--", path],
              { cwd: root },
            );
            return [path, stdout.trim() || null];
          } catch {
            return [path, null];
          }
        }),
      ),
    );
  }
  async function seed(slug: string) {
    const refs = refIdentities(root, ["refs/heads/main", `refs/heads/stintwork/${slug}`]);
    const main = refs.get("refs/heads/main");
    const branch = refs.get(`refs/heads/stintwork/${slug}`);
    if (!main || !branch) return;
    const key = `${main}:${branch}`;
    if (riskyCache.get(slug)?.key === key) return;
    const paths = main === branch ? [] : await branchRiskyPathsAsync(root, slug);
    const commits = await commitsForPaths(branch, paths);
    const latest = refIdentities(root, ["refs/heads/main", `refs/heads/stintwork/${slug}`]);
    if (
      latest.get("refs/heads/main") === main &&
      latest.get(`refs/heads/stintwork/${slug}`) === branch
    )
      riskyCache.set(slug, { key, paths, commits });
  }
  function read(
    project: ReturnType<ProjectFilesReader>,
    snapshot: ProjectSnapshot,
    stints?: readonly Stint[],
  ) {
    readMemoryProposals(project.files, snapshot, stints);
    const refs = refIdentities(root, [
      "refs/heads/main",
      ...snapshot.workItems
        .filter((item) => project.worktreePaths.has(item.slug) && !item.merged)
        .map((item) => `refs/heads/stintwork/${item.slug}`),
    ]);
    const main = refs.get("refs/heads/main");
    let checkHistory: ReturnType<typeof checks.history> | undefined;
    for (const item of snapshot.workItems) {
      if (
        snapshot.setup.tracker === "github-issues" &&
        !(item as { github?: { bound?: boolean } }).github?.bound
      )
        continue;
      const path = project.worktreePaths.get(item.slug);
      if (path) item.worktreePath = path;
      try {
        checkHistory ??= checks.history();
        Object.assign(item, checks.evidence(item.slug, item, checkHistory));
        item.checkCommands = checks.commands();
        if (item.pullRequest)
          item.pullRequestChecks = readPullRequestChecks(root, item.pullRequest);
        if (path || item.merged) {
          const branch = refs.get(`refs/heads/stintwork/${item.slug}`);
          const key = main && branch ? `${main}:${branch}` : undefined;
          const cached = riskyCache.get(item.slug);
          item.riskyPaths =
            item.merged || (main && main === branch)
              ? []
              : key && cached?.key === key
                ? cached.paths
                : branchRiskyPaths(root, item.slug, main && branch ? { main, branch } : undefined);
          item.riskyPathCommits =
            key && cached?.key === key
              ? cached.commits
              : Object.fromEntries(
                  item.riskyPaths.map(({ path }) => [
                    path,
                    commitForPath(branch ?? `refs/heads/stintwork/${item.slug}`, path),
                  ]),
                );
          if (!item.merged && key)
            riskyCache.set(item.slug, {
              key,
              paths: item.riskyPaths,
              commits: item.riskyPathCommits,
            });
          item.headCommit =
            item.merged?.commit ??
            (path ? headIdentity(path) : undefined) ??
            execFileSync("git", ["rev-parse", "HEAD"], {
              cwd: path,
              encoding: "utf8",
              stdio: ["ignore", "pipe", "pipe"],
            }).trim();
          item.evidenceChangedPaths = readEvidenceChangedPaths(path ?? root, item.headCommit, [
            ...item.stints.flatMap((stint) => (stint.findings ? [stint.findings.commit] : [])),
            ...(item.checks ?? []).map((result) => result.commit),
            ...(item.pullRequestChecks ? [item.pullRequestChecks.headCommit] : []),
          ]);
        }
        const failure = snapshot.warnings.find(
          ({ path: warningPath, message }) =>
            warningPath === `.scratch/${item.slug}/review.yaml` ||
            (message.startsWith("Cannot derive memory proposals:") &&
              item.stints.some(({ id }) => warningPath === `.stintwork/local/stints/${id}.jsonl`)),
        );
        if (failure) throw new Error(failure.message);
      } catch (error) {
        item.reviewEvidenceError = `Cannot read Review evidence: ${String(error)}`;
        snapshot.warnings.push({
          path: `.scratch/${item.slug}/workflow.yaml`,
          message: item.reviewEvidenceError,
        });
      }
    }
    snapshot.attentionItems = deriveAttentionItems(snapshot);
  }
  return Object.assign(read, { seed });
}

export type ReviewEvidenceReader = ((
  project: ReturnType<ProjectFilesReader>,
  snapshot: ProjectSnapshot,
  stints?: readonly Stint[],
) => void) & { seed?(slug: string): Promise<void> };
