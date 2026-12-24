// SPDX-License-Identifier: Apache-2.0

import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { lstat, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { CoreTextError } from "@stintwork/core";
import { withGitIdentity } from "./checkpoints.js";

const execute = promisify(execFile);
const gitAt = (cwd: string) => async (args: string[]) =>
  (await execute("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 })).stdout;
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const markers = (data: string) =>
  /^<<<<<<< .*\r?$/m.test(data) &&
  /^<<<<<<< .*\r?$[\s\S]*?^=======\r?$[\s\S]*?^>>>>>>> .*\r?$/m.test(data);
async function metadataPath(git: (args: string[]) => Promise<string>) {
  return (
    await git([
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "stintwork-conflict-merge.json",
    ])
  ).trim();
}
async function head(git: (args: string[]) => Promise<string>) {
  return git(["rev-parse", "--verify", "MERGE_HEAD"]).then(
    (value) => value.trim(),
    (error: { code?: number }) => {
      if (error.code === 128) return undefined;
      throw error;
    },
  );
}

type Saved = {
  mainCommit: string;
  headCommit: string;
  files: Record<string, string | null>;
};
function isUnresolved(
  path: string,
  data: Buffer | undefined,
  active: Set<string>,
  saved: Saved | undefined,
  mainCommit: string,
): boolean {
  return (
    !!data &&
    (markers(data.toString("utf8")) ||
      (active.has(path) &&
        (saved?.mainCommit !== mainCommit ||
          saved.files[path] === undefined ||
          saved.files[path] === digest(data))))
  );
}
async function unmerged(git: (args: string[]) => Promise<string>) {
  return [
    ...new Set(
      (await git(["diff", "--name-only", "--diff-filter=U", "-z"])).split("\0").filter(Boolean),
    ),
  ];
}
async function contents(worktree: string, path: string) {
  return readFile(join(worktree, path)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "EISDIR") return undefined;
    throw error;
  });
}
export function readConflictMergeSync(worktree: string, originalPaths: readonly string[] = []) {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: worktree,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  let mainCommit: string;
  try {
    mainCommit = git(["rev-parse", "--verify", "MERGE_HEAD"]).trim();
  } catch (error) {
    if ((error as { status?: number }).status === 128) return undefined;
    throw error;
  }
  const metadata = git([
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "stintwork-conflict-merge.json",
  ]).trim();
  let saved: Saved | undefined;
  try {
    saved = JSON.parse(readFileSync(metadata, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const active = new Set(
    git(["diff", "--name-only", "--diff-filter=U", "-z"]).split("\0").filter(Boolean),
  );
  const paths = new Set([
    ...active,
    ...originalPaths,
    ...(saved?.mainCommit === mainCommit ? Object.keys(saved.files) : []),
  ]);
  const unresolved: string[] = [];
  for (const path of paths) {
    let data: Buffer;
    try {
      data = readFileSync(join(worktree, path));
    } catch (error) {
      if (["ENOENT", "EISDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) continue;
      throw error;
    }
    if (isUnresolved(path, data, active, saved, mainCommit)) unresolved.push(path);
  }
  return { mainCommit, unresolved: unresolved.sort() };
}
// A ticket merge is already open. Capture the unmerged files before the
// agent edits them, without restarting the merge or writing Ship metadata.
export type TicketResolution = Saved & { index: string; branch: string };
// Pin the automatically staged portion at conflict time. Neither waiting for
// capacity nor an explicit retry authorizes sweeping in other staged edits.
export async function ticketMergeIndex(worktree: string, paths: string[]) {
  const git = gitAt(worktree);
  const entries = (
    await git(["diff", "--cached", "--raw", "--no-abbrev", "--no-renames", "-z", "HEAD", "--"])
  ).split("\0");
  const conflicts = new Set(paths);
  const hash = createHash("sha256");
  for (let i = 0; i + 1 < entries.length; i += 2) {
    if (!conflicts.has(entries[i + 1]))
      hash
        .update(entries[i])
        .update("\0")
        .update(entries[i + 1])
        .update("\0");
  }
  return hash.digest("hex");
}
export async function prepareTicketResolution(
  worktree: string,
  branch: string,
  headCommit: string,
  mainCommit: string,
  paths: string[],
  index: string,
): Promise<TicketResolution> {
  const git = gitAt(worktree);
  const files: Saved["files"] = Object.create(null);
  const active = new Set(await unmerged(git));
  for (const path of paths) {
    if (path.startsWith("/") || path.split("/").includes(".."))
      throw new Error("Invalid conflict path");
    const data = active.has(path) ? await contents(worktree, path) : undefined;
    files[path] = data ? digest(data) : null;
  }
  const resolution = {
    branch,
    headCommit,
    mainCommit,
    files,
    index,
  };
  await assertTicketResolution(worktree, resolution);
  return resolution;
}
export async function assertTicketResolution(worktree: string, expected: TicketResolution) {
  const git = gitAt(worktree);
  if (
    (await git(["symbolic-ref", "HEAD"])).trim() !== `refs/heads/${expected.branch}` ||
    (await git(["rev-parse", "HEAD"])).trim() !== expected.headCommit ||
    (await head(git)) !== expected.mainCommit ||
    (await ticketMergeIndex(worktree, Object.keys(expected.files))) !== expected.index
  )
    throw new CoreTextError({ code: "git.ticketMergeChanged" });
}

export async function readConflictMerge(
  worktree: string,
  originalPaths: readonly string[] = [],
  resolution?: TicketResolution,
) {
  const git = gitAt(worktree);
  const mainCommit = await head(git);
  if (!mainCommit) return undefined;
  const saved: Saved | undefined =
    resolution ??
    (await readFile(await metadataPath(git), "utf8").then(
      JSON.parse,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      },
    ));
  const active = new Set(await unmerged(git));
  const paths = new Set([
    ...active,
    ...originalPaths,
    ...(saved?.mainCommit === mainCommit ? Object.keys(saved.files) : []),
  ]);
  const unresolved: string[] = [];
  for (const path of paths) {
    const data = await contents(worktree, path);
    if (!data) continue;
    if (isUnresolved(path, data, active, saved, mainCommit)) unresolved.push(path);
  }
  return { mainCommit, unresolved: unresolved.sort() };
}
export async function beginConflictMerge(worktree: string, mainCommit: string) {
  const git = gitAt(worktree);
  const target = (await git(["rev-parse", "--verify", `${mainCommit}^{commit}`])).trim();
  const existing = await readConflictMerge(worktree);
  if (existing) {
    if (existing.mainCommit !== target) throw new CoreTextError({ code: "git.mergePending" });
    return existing;
  }
  for (const state of [
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
    "sequencer",
    "BISECT_LOG",
  ]) {
    const path = (await git(["rev-parse", "--path-format=absolute", "--git-path", state])).trim();
    if (
      await lstat(path).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return false;
          throw error;
        },
      )
    )
      throw new CoreTextError({ code: "git.mergePending" });
  }
  if ((await git(["status", "--porcelain=v1", "--untracked-files=all"])).trim())
    throw new CoreTextError({ code: "git.mergeDirty" });
  const headCommit = (await git(["rev-parse", "HEAD"])).trim();
  await writeFile(
    await metadataPath(git),
    JSON.stringify({ mainCommit: target, headCommit, files: {} }),
  );
  await withGitIdentity(git, [
    "-c",
    "rerere.enabled=false",
    "merge",
    "--no-commit",
    "--no-ff",
    target,
  ]).catch(async (error: { code?: number }) => {
    if (error.code !== 1 || !(await head(git))) throw error;
  });
  const files: Record<string, string | null> = {};
  for (const path of await unmerged(git)) {
    const data = await contents(worktree, path);
    files[path] = data ? digest(data) : null;
  }
  if (await head(git))
    await writeFile(
      await metadataPath(git),
      JSON.stringify({ mainCommit: target, headCommit, files }),
    );
  if (!(await head(git))) await clearConflictMergeMetadata(worktree);
  return readConflictMerge(worktree);
}

export async function clearConflictMergeMetadata(worktree: string) {
  const git = gitAt(worktree);
  const path = await metadataPath(git);
  await unlink(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}
export async function discardConflictMerge(worktree: string, mainCommit: string) {
  const git = gitAt(worktree);
  if ((await head(git)) !== mainCommit) throw new CoreTextError({ code: "git.mergePending" });
  const saved: Saved = JSON.parse(await readFile(await metadataPath(git), "utf8"));
  if (
    saved.mainCommit !== mainCommit ||
    !saved.headCommit ||
    (await git(["rev-parse", "HEAD"])).trim() !== saved.headCommit
  )
    throw new CoreTextError({ code: "git.mergePending" });
  try {
    await git(["merge", "--abort"]);
  } catch {
    await git(["reset", "--merge", saved.headCommit]);
  }
  await git(["reset", "--hard", saved.headCommit]);
  await git(["clean", "-fd"]);
  await clearConflictMergeMetadata(worktree);
}
