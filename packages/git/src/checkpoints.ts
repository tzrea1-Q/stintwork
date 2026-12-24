// SPDX-License-Identifier: Apache-2.0

import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { CoreTextError, githubWorkflowPath, isProjectMemoryPath } from "@stintwork/core";
import {
  assertTicketResolution,
  clearConflictMergeMetadata,
  readConflictMerge,
  type TicketResolution,
} from "./conflict-merge.js";
import { riskyPathReasons } from "./risky-paths.js";

const execute = promisify(execFile);

export type CheckpointWarning = {
  path: string;
  reasons: ("likely-secret" | "large-file" | "generated-directory")[];
  excluded: true;
};

export async function withGitIdentity(git: (args: string[]) => Promise<string>, args: string[]) {
  const identity = await Promise.all(
    ["name", "email"].map((field) =>
      git(["config", "--get", `user.${field}`]).catch((error: { code?: number }) => {
        if (error.code !== 1) throw error;
        return "";
      }),
    ),
  );
  const name = identity[0] || "Stintwork";
  const email = identity[1] || "stintwork@localhost";
  return git([
    "-c",
    `user.name=${name}`,
    "-c",
    `user.email=${email}`,
    ...(args[0] === "commit"
      ? ["commit", "--author", `${name} <${email}>`, ...args.slice(1)]
      : args),
  ]);
}

export async function commitWithIdentity(git: (args: string[]) => Promise<string>, args: string[]) {
  return withGitIdentity(git, ["commit", ...args]);
}

export async function commitStintworkSetup(
  worktree: string,
  workItem: string,
  files: readonly string[],
  message = `Stintwork setup for work item ${workItem}`,
): Promise<string | null> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(workItem))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const allowed = new Set([".gitignore", `.scratch/${workItem}/workflow.yaml`]);
  if (files.some((file) => !allowed.has(file) && !githubWorkflowPath(file)))
    throw new CoreTextError({ code: "git.invalidSetupFile" });
  if (!files.length) return null;

  const git = async (args: string[]) =>
    (await execute("git", args, { cwd: worktree })).stdout.trim();
  const changed = await git(["status", "--porcelain=v1", "--untracked-files=all", "--", ...files]);
  if (!changed) return null;
  await git(["add", "--", ...files]);
  await commitWithIdentity(git, ["--only", "-m", message, "--", ...files]);
  return git(["rev-parse", "HEAD"]);
}

export async function createCheckpoint(
  worktree: string,
  stint: { id: string; workItem: string; ticket: number | null; status: string },
  onWarnings?: (warnings: CheckpointWarning[]) => void,
  resolution?: TicketResolution,
): Promise<string> {
  const git = async (args: string[], input?: string) => {
    const execution = execute("git", args, { cwd: worktree, maxBuffer: 16 * 1024 * 1024 });
    if (input !== undefined) execution.child.stdin?.end(input);
    const { stdout } = await execution;
    return args.includes("-z") ? stdout : stdout.trim();
  };
  const merge = await readConflictMerge(worktree, [], resolution);
  if (resolution) {
    if (!merge) throw new CoreTextError({ code: "git.ticketMergeClosed" });
    await assertTicketResolution(worktree, resolution);
  }
  if (merge?.unresolved.length)
    throw new CoreTextError({
      code: "git.mergeUnresolved",
      params: { paths: merge.unresolved.join(", ") },
    });
  const stagedPaths = new Set(
    (await git(["diff", "--cached", "--name-only", "--no-renames", "-z", "HEAD", "--"]))
      .split("\0")
      .filter(Boolean),
  );
  const outputs = await Promise.all([
    git(["diff", "--name-only", "--no-renames", "-z", "HEAD", "--"]),
    git(["ls-files", "--others", "--exclude-standard", "-z"]),
    git(["diff", "--name-only", "--no-renames", "-z", "--"]),
  ]);
  const pending = new Set(outputs.slice(1).flatMap((output) => output.split("\0").filter(Boolean)));
  const paths = [
    ...new Set([
      ...stagedPaths,
      ...outputs.flatMap((output) => output.split("\0").filter(Boolean)),
    ]),
  ].sort();
  const warnings: CheckpointWarning[] = [];
  for (const path of paths) {
    const stat = await lstat(join(worktree, path)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    const stagedSize = stagedPaths.has(path)
      ? await git(["cat-file", "-s", `:${path}`])
          .then(Number)
          .catch((error: { code?: number }) => {
            if (error.code !== 128) throw error;
            return undefined;
          })
      : undefined;
    if (!stat && stagedSize === undefined) continue;
    let reasons = riskyPathReasons(path, Math.max(stat?.size ?? 0, stagedSize ?? 0));
    if (reasons.length && merge && stat?.isFile()) {
      const [actual, main] = await Promise.all([
        git(["hash-object", "--", path]),
        git(["rev-parse", `${merge.mainCommit}:${path}`]).catch(() => ""),
      ]);
      if (actual === main) reasons = [];
    }
    if (reasons.length) warnings.push({ path, reasons, excluded: true });
  }
  onWarnings?.(warnings);
  const excluded = new Set(warnings.map(({ path }) => path));
  if (resolution && excluded.size) throw new CoreTextError({ code: "git.ticketMergeExcluded" });
  if (merge && excluded.size)
    await git(
      [
        "--literal-pathspecs",
        "reset",
        "-q",
        "HEAD",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
      ],
      `${[...excluded].join("\0")}\0`,
    );
  const safe = paths.filter(
    (path) =>
      (resolution ? Object.hasOwn(resolution.files, path) : merge || pending.has(path)) &&
      !excluded.has(path),
  );
  if (safe.length)
    await git(
      ["--literal-pathspecs", "add", "--all", "--pathspec-from-file=-", "--pathspec-file-nul"],
      `${safe.join("\0")}\0`,
    );
  if (merge) {
    const unmerged = (await git(["diff", "--name-only", "--diff-filter=U", "-z"]))
      .split("\0")
      .filter(Boolean);
    if (unmerged.length)
      throw new CoreTextError({
        code: "git.mergeUnresolved",
        params: { paths: unmerged.join(", ") },
      });
  }
  const changed = (
    await git(["diff", "--cached", "--name-only", "--no-renames", "-z", "HEAD", "--"])
  )
    .split("\0")
    .filter((path) => path && !excluded.has(path));
  if (merge) {
    if (resolution) await assertTicketResolution(worktree, resolution);
    await commitWithIdentity(
      (args) => git(args),
      [
        "-m",
        `Checkpoint: stint ${stint.id}; work item ${stint.workItem}; ticket ${stint.ticket ?? "none"}; ${stint.status}`,
      ],
    );
    if (resolution) {
      if (
        (await git(["--no-replace-objects", "show", "-s", "--format=%P", "HEAD"])) !==
        `${resolution.headCommit} ${resolution.mainCommit}`
      )
        throw new CoreTextError({ code: "git.ticketMergeParents" });
    } else await clearConflictMergeMetadata(worktree).catch(() => {});
  } else if (changed.length) {
    await commitWithIdentity(
      (args) =>
        git(
          ["--literal-pathspecs", ...args],
          args.includes("commit") ? `${changed.join("\0")}\0` : undefined,
        ),
      [
        "--only",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
        "-m",
        `Checkpoint: stint ${stint.id}; work item ${stint.workItem}; ticket ${stint.ticket ?? "none"}; ${stint.status}`,
      ],
    );
  }
  return (await git(["rev-parse", "HEAD"])).trim();
}

export async function changedSince(
  root: string,
  checkpointCommit: string,
  workItem: string,
): Promise<string[]> {
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(checkpointCommit))
    throw new CoreTextError({ code: "git.invalidCheckpoint" });
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(workItem))
    throw new CoreTextError({ code: "git.invalidSlug" });
  const prefix = `.scratch/${workItem}/`;
  const paths = [
    `${prefix}spec.md`,
    `${prefix}issues/`,
    `${prefix}workflow.yaml`,
    `${prefix}review.yaml`,
    ".stintwork/github/",
    "GLOSSARY.md",
    "AGENTS.md",
    "CLAUDE.md",
    "docs/adr/",
    "docs/agents/",
  ];
  const outputs = await Promise.all(
    [
      ["diff", "--name-only", "--no-renames", "-z", checkpointCommit, "--", ...paths],
      ["ls-files", "--others", "--exclude-standard", "-z", "--", ...paths],
    ].map((args) => execute("git", ["--literal-pathspecs", ...args], { cwd: root })),
  );
  return [...new Set(outputs.flatMap(({ stdout }) => stdout.split("\0")))]
    .filter(
      (path) =>
        isProjectMemoryPath(path) ||
        path === `${prefix}spec.md` ||
        path === `${prefix}workflow.yaml` ||
        path === `${prefix}review.yaml` ||
        (/^github-\d+$/.test(workItem) &&
          new RegExp(`^\\.stintwork/github/[^/]+/[^/]+/${workItem.slice(7)}/workflow\\.yaml$`).test(
            path,
          )) ||
        (path.startsWith(`${prefix}issues/`) &&
          /^\d{2,}-[^/]+\.md$/.test(path.slice(`${prefix}issues/`.length))),
    )
    .sort();
}
