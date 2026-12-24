// SPDX-License-Identifier: Apache-2.0
import { indexProject, type indexStints, type ProjectSnapshot } from "@stintwork/core";
import type { GithubDiscovery } from "./github-discovery.js";
import {
  bindGithubIdentities,
  githubSnapshotFiles,
  projectGithubGates,
} from "./github-snapshot.js";
import { measureSnapshot } from "./snapshot-metrics.js";
import type { ProjectFilesReader } from "./work-item-files.js";

export function resolveProjectSnapshot(
  project: ReturnType<ProjectFilesReader>,
  getSnapshot?: () => ProjectSnapshot,
  indexedStints?: ReturnType<typeof indexStints>,
) {
  return measureSnapshot(() => buildProjectSnapshot(project, getSnapshot, indexedStints));
}

function buildProjectSnapshot(
  project: ReturnType<ProjectFilesReader>,
  getSnapshot?: () => ProjectSnapshot,
  indexedStints?: ReturnType<typeof indexStints>,
) {
  const current = getSnapshot?.();
  if (current?.setup.tracker !== "github-issues" || !current.github)
    return indexProject(project.files, { name: "" }, indexedStints);
  let github = structuredClone(current.github);
  try {
    if (github.repositoryId) github = bindGithubIdentities(github as GithubDiscovery, project);
  } catch {
    github = { ...github, items: [], complete: false, errorCode: "identity" };
  }
  const snapshot = indexProject(
    githubSnapshotFiles(project, github),
    {
      name: current.name,
      branch: current.branch,
      agents: current.agents,
      github,
    },
    indexedStints,
  );
  for (const item of snapshot.workItems) {
    const cached = current.workItems.find(({ slug }) => slug === item.slug);
    if (cached)
      Object.assign(item, {
        worktreePath: cached.worktreePath,
        conflictMerge: cached.conflictMerge,
        conflictResolutionAgent: cached.conflictResolutionAgent,
        memoryProposals: cached.memoryProposals,
        memoryProposalError: cached.memoryProposalError,
        headCommit: cached.headCommit,
        checks: cached.checks,
        pullRequestChecks: cached.pullRequestChecks,
        checkExecution: cached.checkExecution,
        latestCheckExecution: cached.latestCheckExecution,
        reviewChecks: cached.reviewChecks,
        checkCommands: cached.checkCommands,
        evidenceChangedPaths: cached.evidenceChangedPaths,
        reviewEvidenceError: cached.reviewEvidenceError,
        riskyPaths: cached.riskyPaths,
        riskyPathCommits: cached.riskyPathCommits,
      });
  }
  projectGithubGates(snapshot, project.root ?? process.cwd(), project);
  return snapshot;
}
