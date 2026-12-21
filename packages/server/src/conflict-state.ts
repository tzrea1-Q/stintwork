// SPDX-License-Identifier: Apache-2.0
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readConflictMergeSync } from "@stintwork/git";

export function conflictState(worktree: string | undefined) {
  if (!worktree) return undefined;
  const dotGit = join(worktree, ".git");
  let directory = dotGit;
  try {
    const link = readFileSync(dotGit, "utf8").trim();
    if (!link.startsWith("gitdir: ")) throw new Error("Invalid Git worktree metadata");
    directory = resolve(worktree, link.slice(8));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EISDIR") throw error;
  }
  return lstatSync(join(directory, "MERGE_HEAD"), { throwIfNoEntry: false })
    ? readConflictMergeSync(worktree)
    : undefined;
}
