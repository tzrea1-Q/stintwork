// SPDX-License-Identifier: Apache-2.0
import { ticketBranchPrefix, type Stint, type TicketRetention } from "@stintwork/core";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { listWorkItemWorktreesAsync } from "./worktrees.js";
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
    branch: `${ticketBranchPrefix(slug)}${name}`,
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
  // Match the branch creation reflog to a marker that disappears with this
  // particular linked worktree. A reused name or checkpoint alone proves neither.
  const owner = randomUUID();
  const git = gitAt(item.path);
  await git([
    "update-ref",
    "--no-deref",
    "--create-reflog",
    "-m",
    `Stintwork ticket ${owner}`,
    `refs/heads/${ticket.branch}`,
    base,
    "",
  ]);
  await git(["worktree", "add", ticket.path, ticket.branch]);
  await assertBranch(ticket.path, ticket.branch, base);
  const admin = await gitAt(ticket.path)(["rev-parse", "--absolute-git-dir"]);
  await writeFile(join(admin, "stintwork-ticket"), `${owner}\n${directoryIdentity(ticket.path)}`, {
    flag: "wx",
  });
  return base;
}

export class TicketMergeError extends Error {
  constructor(
    readonly problem: NonNullable<Awaited<ReturnType<typeof verifyTicketMerge>>["problem"]>,
    message: string,
  ) {
    super(message);
  }
}

export async function mergeTicket(item: Worktree, ticket: Worktree, tip: string, before: string) {
  const git = gitAt(item.path);
  await assertBranch(ticket.path, ticket.branch, tip);
  await assertBranch(item.path, item.branch, before);
  if (await git(["status", "--porcelain"]))
    throw new TicketMergeError("dirty", `Uncommitted changes in ${item.path}`);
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
  if (result.problem)
    throw new TicketMergeError(
      result.problem,
      `Cannot verify merge in ${item.path}: ${result.problem}`,
    );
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

function directoryIdentity(path: string) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isDirectory() || realpathSync(path) !== path)
    throw new Error("Ticket worktree path changed");
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

function ticketOwner(path: string, admin: string, registry: string) {
  const marker = join(admin, "stintwork-ticket");
  if (
    dirname(admin) !== registry ||
    realpathSync(admin) !== admin ||
    !lstatSync(marker, { throwIfNoEntry: false })?.isFile()
  )
    return;
  const identity = directoryIdentity(path);
  const text = readFileSync(marker, "utf8");
  const [owner] = text.split("\n");
  if (/^[a-f0-9-]{36}$/.test(owner) && text === `${owner}\n${identity}`) return { owner, identity };
}

function matchesCreation(log: string, base: string, owner: string) {
  return (
    !/ branch: (?:copied|renamed) /i.test(log) &&
    log.split("\n").at(-1) === `${base} Stintwork ticket ${owner}`
  );
}

export function assertTicketOwner(root: string, tree: Worktree, base: string) {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trimEnd();
  const registry = join(
    git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
    "worktrees",
  );
  const admin = git(tree.path, "rev-parse", "--absolute-git-dir");
  const marker = ticketOwner(tree.path, admin, registry);
  if (
    !marker ||
    !matchesCreation(
      git(root, "reflog", "show", "--format=%H %gs", `refs/heads/${tree.branch}`),
      base,
      marker.owner,
    )
  )
    throw new Error(`Cannot verify ownership of ticket worktree ${tree.path}`);
}

async function filesToKeep(path: string, admin: string): Promise<TicketRetention | undefined> {
  const git = gitAt(path);
  const operations = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "REBASE_HEAD",
    "BISECT_START",
    "sequencer",
    "rebase-merge",
    "rebase-apply",
    "index.lock",
    "locked",
  ];
  if ((await readdir(admin)).some((entry) => operations.includes(entry))) return "operation";
  // Skip-worktree and assume-unchanged can hide edits even from worktree remove.
  const tracked = await git(["ls-files", "-v", "-z"]);
  if (tracked.split("\0").some((entry) => entry && !entry.startsWith("H "))) return "dirty";
  const { stdout: status, stderr } = await execute(
    "git",
    [
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.untrackedCache=false",
      "status",
      "--porcelain=v1",
      "-z",
      "--ignored",
      "--untracked-files=all",
      "--ignore-submodules=none",
    ],
    { cwd: path, maxBuffer: 16 * 1024 * 1024 },
  );
  // Git can warn about unreadable directories and still exit successfully.
  if (stderr) return "dirty";
  for (const entry of status.split("\0")) {
    if (!entry) continue;
    // ensureLocalIgnore creates this one disposable file in every ticket.
    if (entry === "!! .stintwork/local/.gitignore") {
      const ignore = join(path, ".stintwork/local/.gitignore");
      if ((await lstat(ignore)).isFile() && (await readFile(ignore, "utf8")) === "*\n") continue;
    }
    if (entry.startsWith("!! ")) return "ignored";
    if (entry.startsWith("?? ")) return "untracked";
    return "dirty";
  }
}

// Called under the repo lock and the work item's merge queue. Cleanup is
// best-effort; a refusal must not turn a verified merge into a failed one.
export async function cleanupMergedTicket(
  root: string,
  stint: Pick<Stint, "id" | "workItem" | "ticket" | "worktree" | "baseCommit" | "checkpointCommit">,
  result: NonNullable<Stint["ticketMerge"]>,
  resolved: (path: string) => boolean,
): Promise<TicketRetention | undefined> {
  const { workItem, ticket, worktree, checkpointCommit: tip } = stint;
  if (result.state !== "verified" || !tip || !ticket) return "merge";
  let refusal: TicketRetention = "ownership";
  try {
    const { worktrees, registryPath } = await listWorkItemWorktreesAsync(root);
    const item = worktrees.get(workItem);
    if (!item) return "ownership";
    const { path, branch } = ticketWorktree(item.path, workItem, ticket, stint.id);
    if (worktree.path !== path || worktree.branch !== branch || path === (await realpath(root)))
      return "ownership";
    const git = gitAt(item.path);
    const ref = `refs/heads/${branch}`;
    // Recovery can replay a landing after either removal, before the log append.
    const exists = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!exists)
      return (await git(["for-each-ref", "--format=%(refname)", ref])) ? "branch" : undefined;
    if (!exists.isDirectory()) return "ownership";
    const admin = await gitAt(path)(["rev-parse", "--absolute-git-dir"]);
    const creation = ticketOwner(path, admin, registryPath);
    if (!creation) return "ownership";
    const { owner, identity } = creation;
    const ownsBranch = async () =>
      matchesCreation(
        await git(["reflog", "show", "--format=%H %gs", ref]),
        stint.baseCommit,
        owner,
      );
    const registrations = async () =>
      (await git(["worktree", "list", "--porcelain", "-z"]))
        .split("\0\0")
        .map((record) => record.split("\0"))
        .filter((fields) => fields.includes(`branch ${ref}`));
    refusal = "merge";
    const verified = await verifyTicketMerge(item, result.before, tip);
    if (verified.commit !== result.commit || !resolved(item.path)) return "merge";
    refusal = "ownership";
    const registered = await registrations();
    if (
      registered.length !== 1 ||
      !registered[0].includes(`worktree ${path}`) ||
      !(await ownsBranch())
    )
      return "ownership";
    if (
      identity !== directoryIdentity(path) ||
      ticketOwner(path, admin, registryPath)?.owner !== owner
    )
      return "ownership";
    if ((await assertBranch(path, branch)) !== tip) return "moved";
    refusal = "merge";
    await assertBranch(item.path, item.branch, result.commit);
    refusal = "dirty";
    const reason = await filesToKeep(path, admin);
    if (reason) return reason;
    refusal = "ownership";
    if (identity !== directoryIdentity(path)) return "ownership";
    if ((await assertBranch(path, branch)) !== tip) return "moved";
    refusal = "remove";
    await git(["worktree", "remove", path]);
    refusal = "branch";
    if ((await registrations()).length || !(await ownsBranch())) return "branch";
    // Both refs must still be at the verified commits in the same transaction.
    const update = execute("git", ["update-ref", "--no-deref", "--stdin"], { cwd: item.path });
    update.child.stdin?.end(
      `verify refs/heads/${item.branch} ${result.commit}\ndelete ${ref} ${tip}\n`,
    );
    await update;
    return undefined;
  } catch {
    return refusal;
  }
}
