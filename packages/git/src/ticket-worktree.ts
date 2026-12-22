// SPDX-License-Identifier: Apache-2.0
import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { withGitIdentity } from "./checkpoints.js";

const execute = promisify(execFile);
const gitAt = (cwd: string) => async (args: string[]) =>
  (await execute("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 })).stdout.trimEnd();

export function ticketWorktree(itemPath: string, slug: string, ticket: number, id: string) {
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug) ||
    !Number.isSafeInteger(ticket) ||
    ticket < 1 ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    throw new Error("Invalid ticket worktree identity");
  const name = `${String(ticket).padStart(2, "0")}-${id}`;
  return {
    path: join(dirname(itemPath), `.ticket-${name}`),
    branch: `stintwork-tickets/${slug}/${name}`,
  };
}

export async function assertBranch(path: string, branch: string, commit?: string) {
  const git = gitAt(path);
  if ((await git(["symbolic-ref", "HEAD"])) !== `refs/heads/${branch}`)
    throw new Error(`Expected branch ${branch} in ${path}`);
  const head = await git(["rev-parse", "HEAD"]);
  if (commit && head !== commit)
    throw new Error(`Branch ${branch} moved from ${commit} to ${head}`);
  return head;
}

type Worktree = { path: string; branch: string };

// Another ticket may merge while this one is being prepared. Keep the
// validated base in history and pin the actual tip used to fork this ticket.
export async function ticketBase(item: Worktree, validated: string) {
  const tip = await assertBranch(item.path, item.branch);
  if (tip !== validated) await gitAt(item.path)(["merge-base", "--is-ancestor", validated, tip]);
  return tip;
}

export async function createTicketWorktree(item: Worktree, ticket: Worktree, validated: string) {
  const base = await ticketBase(item, validated);
  if ((await lstat(dirname(ticket.path))).isSymbolicLink())
    throw new Error("Unexpected worktree symlink");
  await gitAt(item.path)(["worktree", "add", "-b", ticket.branch, ticket.path, base]);
  return base;
}

export async function mergeTicket(item: Worktree, ticket: Worktree, tip: string, before: string) {
  const git = gitAt(item.path);
  await assertBranch(ticket.path, ticket.branch, tip);
  await assertBranch(item.path, item.branch, before);
  if (await git(["status", "--porcelain"])) throw new Error(`Uncommitted changes in ${item.path}`);
  // Pin the checkpoint even if another writer moves the ticket ref.
  await withGitIdentity(git, [
    "merge",
    "--ff",
    "--no-edit",
    "--no-autostash",
    "--no-overwrite-ignore",
    "-m",
    `Merge ${ticket.branch} into ${item.branch}`,
    tip,
  ]);
  const result = await verifyTicketMerge(item, before, tip);
  if ("problem" in result)
    throw new Error(`Cannot verify merge in ${item.path}: ${result.problem}`);
  return result.commit;
}

// Verify the recorded objects even if a branch moved while the developer worked.
export async function verifyTicketMerge(item: Worktree, before: string, tip: string) {
  const git = gitAt(item.path);
  const mergeHead = await git(["rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD"]);
  const merging = () =>
    lstat(mergeHead).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    );
  if (await merging()) return { problem: "unfinished" } as const;
  const head = await assertBranch(item.path, item.branch);
  for (const commit of [before, tip]) {
    try {
      await git(["--no-replace-objects", "merge-base", "--is-ancestor", commit, head]);
    } catch (error) {
      if ((error as { code?: number }).code !== 1) throw error;
      return { problem: commit === before ? "missingWorkItem" : "missingTicket" } as const;
    }
  }
  if (await git(["status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=none"]))
    return { problem: "dirty" } as const;
  await assertBranch(item.path, item.branch, head);
  if (await merging()) return { problem: "unfinished" } as const;
  return { commit: head } as const;
}
