// SPDX-License-Identifier: Apache-2.0
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  gateStints,
  gateUnresolvedItems,
  isProjectMemoryPath,
  type GateWorkItem,
  type Stint,
  type WorkflowDefinitions,
  isTicketWorktree,
} from "@stintwork/core";
import { checkpointChangedPaths, checkpointFileDiff } from "@stintwork/git";

export function memoryBase(stint: Stint) {
  return stint.memoryBaseCommit ?? stint.baseCommit;
}

// The first-parent diff of a resolution includes the incoming ticket. Only
// changes relative to both parents belong to the resolution stint.
const mergeResolutionCache = new Map<string, Set<string>>();
export function resolutionChanges(root: string, stint: Stint) {
  const merge = stint.cause?.mergeConflicts;
  if (merge) {
    const base = stint.baseCommit;
    const checkpoint = stint.checkpointCommit ?? undefined;
    const key = JSON.stringify([root, base, merge.mainCommit, checkpoint]);
    const cached = checkpoint && mergeResolutionCache.get(key);
    if (cached) return cached;
    const result = spawnSync("git", ["merge-tree", "--write-tree", base, merge.mainCommit], {
      cwd: root,
      encoding: "utf8",
    });
    const tree = result.stdout?.split("\n")[0];
    if ((result.status !== 0 && result.status !== 1) || !tree || !/^[a-f\d]{40,64}$/i.test(tree))
      throw new Error(`Cannot calculate merge tree: ${result.stderr}`);
    const paths = closeStageProposals(root, base, checkpoint).map(({ path }) => path);
    const changes = new Set(
      paths.filter((path) => {
        const after = hash(checkpoint ? committed(root, checkpoint, path) : current(root, path));
        return [base, merge.mainCommit, tree].every(
          (ref) => hash(committed(root, ref, path)) !== after,
        );
      }),
    );
    if (checkpoint) mergeResolutionCache.set(key, changes);
    return changes;
  }
  const resolution = stint.cause?.ticketResolution;
  if (!resolution) return;
  if (!stint.checkpointCommit) return new Set(stint.brief.changedPaths);
  const changes = new Set(checkpointChangedPaths(root, resolution.tip, stint.checkpointCommit));
  // Git can combine non-overlapping edits from both parents without the resolver.
  return new Set(stint.brief.changedPaths.filter((path) => changes.has(path)));
}

type Content = { mode: string; bytes: Buffer } | null;
export type CloseStageProposal = {
  path: string;
  kind: "added" | "modified" | "deleted";
  hash: string;
  before: string | null;
  after: string | null;
};

function git(root: string, args: string[], buffer = false): Buffer {
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd: root,
    maxBuffer: 16 * 1024 * 1024,
    ...(buffer ? {} : { stdio: ["ignore", "pipe", "pipe"] }),
  });
}

function committed(root: string, commit: string, path: string): Content {
  const entry = git(root, ["ls-tree", "-z", commit, "--", path]).toString();
  if (!entry) return null;
  const match = /^(100644|100755) blob ([a-f\d]+)\t/.exec(entry);
  if (!match) throw new Error(`Memory path is not a regular file: ${path}`);
  return { mode: match[1], bytes: git(root, ["cat-file", "blob", match[2]], true) };
}

function current(root: string, path: string): Content {
  let absolute = root;
  const parts = path.split("/");
  for (const part of parts.slice(0, -1)) {
    absolute = join(absolute, part);
    const parent = lstatSync(absolute, { throwIfNoEntry: false });
    if (!parent) return null;
    if (!parent.isDirectory() || parent.isSymbolicLink())
      throw new Error(`Memory path has an unsafe parent: ${path}`);
  }
  absolute = join(absolute, parts.at(-1) as string);
  const stat = lstatSync(absolute, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error(`Memory path is not a regular file: ${path}`);
  return { mode: stat.mode & 0o111 ? "100755" : "100644", bytes: readFileSync(absolute) };
}

function hash(content: Content) {
  return createHash("sha256")
    .update(content ? `${content.mode}\0` : "deleted\0")
    .update(content?.bytes ?? "")
    .digest("hex");
}

export function gateClosingSet(
  item: GateWorkItem,
  workflows: WorkflowDefinitions,
  stints: readonly Stint[] = [],
  worktree?: string,
  review = false,
) {
  const selected = gateStints(item, workflows);
  const unresolvedItems = gateUnresolvedItems(item, workflows, selected);
  const full = selected
    .map(({ id }) => stints.find((stint) => stint.id === id))
    .filter((stint): stint is Stint => !!stint);
  const bases = new Map(full.map((stint) => [stint.id, memoryBase(stint)]));
  const allProposals = worktree
    ? full.flatMap((stint) => {
        if (stint.status !== "running" && !stint.checkpointCommit) return [];
        // A live ticket edits a different worktree. Only its checkpoint is gate evidence.
        if (stint.status === "running" && isTicketWorktree(stint.worktree)) return [];
        const resolution = resolutionChanges(worktree, stint);
        return closeStageProposals(
          worktree,
          memoryBase(stint),
          stint.status === "running" ? undefined : (stint.checkpointCommit ?? undefined),
        )
          .filter(({ path }) => !resolution || resolution.has(path))
          .map((proposal) => ({
            ...proposal,
            stintId: stint.id,
            diff: stint.checkpointCommit
              ? checkpointFileDiff(
                  worktree,
                  memoryBase(stint),
                  stint.checkpointCommit,
                  proposal.path,
                )
              : git(worktree, [
                  "diff",
                  "--no-ext-diff",
                  "--no-textconv",
                  "--no-color",
                  "--no-renames",
                  memoryBase(stint),
                  "--",
                  proposal.path,
                ]).toString(),
            decided: item.reviewDecisions?.find(
              (decision) =>
                decision.kind === "memory-proposal" &&
                decision.id === `memory-proposal:${JSON.stringify([stint.id, proposal.path])}` &&
                decision.status !== "open",
            )?.status,
          }));
      })
    : [];
  const proposals = allProposals.filter((proposal) => !proposal.decided);
  const groups = [...new Set(proposals.map(({ path }) => path))].map((path) => {
    const entries = allProposals.filter((proposal) => proposal.path === path);
    const first = full.find((stint) => stint.id === entries[0].stintId);
    const reviewWarning =
      review && worktree && first
        ? {
            rejectionChangesContent:
              hash(committed(worktree, memoryBase(first), path)) !== hash(current(worktree, path)),
          }
        : {};
    if (entries.length === 1 || !worktree || !first)
      return { ...entries[0], proposals: entries, ...reviewWarning };
    const after = current(worktree, path);
    return {
      path,
      before: entries[0].before,
      after: after?.bytes.toString("utf8") ?? null,
      ...reviewWarning,
      hash: createHash("sha256")
        .update(
          JSON.stringify({
            entries: entries.map(({ stintId, hash: proposalHash, before, after }) => ({
              stintId,
              baseCommit: bases.get(stintId),
              hash: proposalHash,
              before,
              after,
            })),
            current: hash(after),
          }),
        )
        .digest("hex"),
      proposals: entries,
    };
  });
  return { stints: selected, unresolvedItems, proposals, groups };
}

export function confirmsUnresolvedItems(
  items: ReturnType<typeof gateClosingSet>["unresolvedItems"],
  answers: unknown,
) {
  return (
    Array.isArray(answers) &&
    answers.length === items.length &&
    items.every(({ stintId, unresolved }) =>
      answers.some((answer) => answer?.stintId === stintId && answer.unresolved === unresolved),
    )
  );
}

export function memoryGroupConflict(
  worktree: string,
  item: GateWorkItem,
  stints: readonly Stint[],
  group: ReturnType<typeof gateClosingSet>["groups"][number],
) {
  if (
    item.reviewDecisions?.some((decision) => {
      if (decision.kind !== "memory-proposal" || decision.status !== "accepted") return false;
      try {
        const [stintId, path] = JSON.parse(decision.id.slice("memory-proposal:".length));
        return path === group.path && stints.some((stint) => stint.id === stintId);
      } catch {
        return true;
      }
    })
  )
    return true;
  const grouped = group.proposals.map(({ stintId }) => stints.find(({ id }) => id === stintId));
  if (grouped.some((stint) => !stint?.checkpointCommit)) return true;
  const members = grouped as Stint[];
  const last = members.at(-1);
  if (
    !last?.checkpointCommit ||
    hash(current(worktree, group.path)) !==
      hash(committed(worktree, last.checkpointCommit, group.path))
  )
    return true;
  const allowed = new Set<string>();
  try {
    for (const [index, stint] of members.entries()) {
      execFileSync(
        "git",
        ["merge-base", "--is-ancestor", memoryBase(stint), stint.checkpointCommit as string],
        { cwd: worktree, stdio: "ignore" },
      );
      execFileSync(
        "git",
        [
          "merge-base",
          "--is-ancestor",
          stint.checkpointCommit as string,
          members[index + 1] ? memoryBase(members[index + 1]) : "HEAD",
        ],
        { cwd: worktree, stdio: "ignore" },
      );
      // A non-fast-forward landing appears on the first-parent path in place
      // of the ticket commits. Credit only an exact, unchanged transfer.
      const landing = stint.ticketMerge;
      if (
        landing?.state === "verified" &&
        landing.commit !== stint.checkpointCommit &&
        git(worktree, ["show", "-s", "--format=%P", landing.commit]).toString().trim() ===
          `${landing.before} ${stint.checkpointCommit}` &&
        hash(committed(worktree, landing.before, group.path)) ===
          hash(committed(worktree, memoryBase(stint), group.path)) &&
        hash(committed(worktree, landing.commit, group.path)) ===
          hash(committed(worktree, stint.checkpointCommit as string, group.path))
      )
        allowed.add(landing.commit);
      for (const commit of git(worktree, [
        "rev-list",
        "--first-parent",
        "--full-history",
        `${memoryBase(stint)}..${stint.checkpointCommit}`,
        "--",
        group.path,
      ])
        .toString()
        .trim()
        .split("\n"))
        if (commit) allowed.add(commit);
    }
    const changes = git(worktree, [
      "rev-list",
      "--first-parent",
      "--full-history",
      `${memoryBase(members[0])}..HEAD`,
      "--",
      group.path,
    ])
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean);
    return changes.some((commit) => !allowed.has(commit));
  } catch {
    return true;
  }
}

/** Compare base with either the worktree or an immutable checkpoint, including untracked files. */
export function closeStageProposals(
  root: string,
  base: string,
  checkpoint?: string,
): CloseStageProposal[] {
  if (
    !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(base) ||
    (checkpoint && !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(checkpoint))
  )
    throw new Error("Invalid commit");
  const paths = git(root, [
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    base,
    ...(checkpoint ? [checkpoint] : []),
    "--",
  ])
    .toString()
    .split("\0");
  if (!checkpoint)
    paths.push(
      ...git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0"),
    );
  return [...new Set(paths)]
    .filter(isProjectMemoryPath)
    .sort()
    .flatMap((path) => {
      const before = committed(root, base, path);
      const after = checkpoint ? committed(root, checkpoint, path) : current(root, path);
      if (hash(before) === hash(after)) return [];
      return [
        {
          path,
          kind: before
            ? after
              ? ("modified" as const)
              : ("deleted" as const)
            : ("added" as const),
          hash: hash(after),
          before: before?.bytes.toString("utf8") ?? null,
          after: after?.bytes.toString("utf8") ?? null,
        },
      ];
    });
}
