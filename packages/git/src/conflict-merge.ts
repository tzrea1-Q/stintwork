// SPDX-License-Identifier: Apache-2.0
import { CoreTextError } from "@stintwork/core";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, lstat, mkdtemp, readFile, readdir, rm, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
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
  headCommit?: string;
  snapshot?: string;
  files: Record<string, string | null>;
};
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
    if (
      markers(data.toString("utf8")) ||
      (active.has(path) &&
        (saved?.mainCommit !== mainCommit ||
          saved.files[path] === undefined ||
          saved.files[path] === digest(data)))
    )
      unresolved.push(path);
  }
  return { mainCommit, unresolved: unresolved.sort() };
}
export async function readConflictMerge(worktree: string, originalPaths: readonly string[] = []) {
  const git = gitAt(worktree);
  const mainCommit = await head(git);
  if (!mainCommit) return undefined;
  const saved: Saved | undefined = await readFile(await metadataPath(git), "utf8").then(
    JSON.parse,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    },
  );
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
    if (
      markers(data.toString("utf8")) ||
      (active.has(path) &&
        (saved?.mainCommit !== mainCommit ||
          saved.files[path] === undefined ||
          saved.files[path] === digest(data)))
    )
      unresolved.push(path);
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
  const snapshot = await mkdtemp(`${await metadataPath(git)}-snapshot-`);
  try {
    for (const entry of await readdir(worktree)) {
      if (entry === ".git") continue;
      await cp(join(worktree, entry), join(snapshot, entry), {
        recursive: true,
        preserveTimestamps: true,
        verbatimSymlinks: true,
      });
    }
    await writeFile(
      await metadataPath(git),
      JSON.stringify({ mainCommit: target, headCommit, snapshot, files: {} }),
    );
  } catch (error) {
    await rm(snapshot, { recursive: true, force: true });
    throw error;
  }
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
      JSON.stringify({ mainCommit: target, headCommit, snapshot, files }),
    );
  if (!(await head(git))) await clearConflictMergeSnapshot(worktree);
  return readConflictMerge(worktree);
}

export async function clearConflictMergeSnapshot(worktree: string) {
  const git = gitAt(worktree);
  const path = await metadataPath(git);
  const saved: Saved = JSON.parse(await readFile(path, "utf8"));
  if (
    !saved.snapshot?.startsWith(`${path}-snapshot-`) ||
    saved.snapshot.slice(path.length + 10).includes("/")
  )
    throw new CoreTextError({ code: "git.mergePending" });
  await rm(saved.snapshot, { recursive: true, force: true });
  await unlink(path);
}
export async function discardConflictMerge(worktree: string, mainCommit: string) {
  const git = gitAt(worktree);
  if ((await head(git)) !== mainCommit) throw new CoreTextError({ code: "git.mergePending" });
  const saved: Saved = JSON.parse(await readFile(await metadataPath(git), "utf8"));
  if (
    saved.mainCommit !== mainCommit ||
    !saved.headCommit ||
    !saved.snapshot ||
    !saved.snapshot.startsWith(`${await metadataPath(git)}-snapshot-`) ||
    saved.snapshot.slice((await metadataPath(git)).length + 10).includes("/") ||
    (await git(["rev-parse", "HEAD"])).trim() !== saved.headCommit
  )
    throw new CoreTextError({ code: "git.mergePending" });
  await git(["merge", "--abort"]);
  await git(["reset", "--hard", saved.headCommit]);
  await git(["clean", "-ffdx"]);
  for (const entry of await readdir(saved.snapshot!)) {
    await cp(join(saved.snapshot!, entry), join(worktree, entry), {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
  }
  await clearConflictMergeSnapshot(worktree);
}
