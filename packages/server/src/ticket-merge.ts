// SPDX-License-Identifier: Apache-2.0
import {
  CoreTextError,
  indexWorkItems,
  stageHistory,
  pausedTickets,
  type WorkflowDefinitions,
  type ProjectSnapshot,
  type Stint,
  type StintLogEntry,
  type TicketConflict,
  type TicketRetention,
  isTicketWorktree,
  ticketsForSelection,
} from "@stintwork/core";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { verifyStintWorktree } from "./stint-history.js";
import {
  assertBranch,
  cleanupMergedTicket,
  withRepoLock,
  mergeTicket,
  TicketMergeError,
  ticketMergeIndex,
  verifyTicketMerge,
} from "@stintwork/git";
import { conflictState } from "./conflict-state.js";
import { createNodeRepoFiles } from "./repo-files.js";

// A new authorization for all tickets or a round does not retry a failure.
export function ticketsForDispatch(
  item: ProjectSnapshot["workItems"][number],
  stage = item.stage,
  workflows?: WorkflowDefinitions,
) {
  const tickets = ticketsForSelection(item, stage, workflows);
  if (!stage || item.github) return tickets;
  const paused = pausedTickets(stageHistory(item, workflows, stage), stage);
  return tickets.map((ticket) =>
    paused.has(ticket.number) ? { ...ticket, status: "paused" } : ticket,
  );
}

export function resolvedInWorktree(path: string, slug: string, number: number) {
  const files = createNodeRepoFiles(path);
  const prefix = `.scratch/${slug}/issues/`;
  const { workItems, warnings } = indexWorkItems({
    list: () => files.list(prefix),
    read: files.read,
  });
  const ticket = workItems[0]?.tickets.find((entry) => entry.number === number);
  return (
    !!ticket?.resolved &&
    !warnings.some(
      (warning) =>
        (warning.path === ticket.path &&
          !warning.message.startsWith("Blocked by references missing ticket ")) ||
        warning.message === `Duplicate ticket number ${number}`,
    )
  );
}

export function outstandingMerge<
  T extends Pick<Stint, "workItem" | "ticketMerge" | "ticket" | "endedAt">,
>(stints: readonly T[], slug: string) {
  const outstanding = stints.filter(
    (stint) =>
      stint.workItem === slug && stint.ticketMerge && stint.ticketMerge.state !== "verified",
  );
  return (
    outstanding.find((entry) => entry.ticketMerge?.state === "blocked") ??
    outstanding.sort(compareCompletions)[0]
  );
}

// Read the old branch only. A retry forks from the current work item tip,
// then merges the pinned checkpoint into its own new worktree.
export function verifyRetrySource(root: string, stint: Stint) {
  const path = verifyStintWorktree(root, stint);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: path, encoding: "utf8" }).trim();
  const head = git("rev-parse", "HEAD");
  if (conflictState(path) || git("status", "--porcelain"))
    throw new CoreTextError({ code: "brief.retryUnsafe", params: { path } });
  if (stint.checkpointCommit && head === stint.checkpointCommit) return head;
  if (!stint.checkpointCommit && stint.retryConflict) {
    try {
      git("merge-base", "--is-ancestor", stint.baseCommit, head);
      git("merge-base", "--is-ancestor", stint.retryConflict.tip, head);
      return head;
    } catch {
      /* An unresolved or unrelated commit is not a retry source. */
    }
  }
  throw new CoreTextError({ code: "brief.retryUnsafe", params: { path } });
}

type MergeResult = Extract<StintLogEntry, { type: "ticket_merge" }>["result"];

export async function checkTicketConflict(
  path: string | undefined,
  slug: string,
  ticket: number,
  before: string,
  conflict: Pick<TicketConflict, "target" | "tip">,
): Promise<{ problem: TicketConflict["problem"] } | { commit: string }> {
  if (!path || conflict.target !== `stintwork/${slug}`) return { problem: "unavailable" };
  try {
    const result = await verifyTicketMerge({ path, branch: conflict.target }, before, conflict.tip);
    if ("problem" in result) return result;
    if (!resolvedInWorktree(path, slug, ticket)) return { problem: "unresolved" };
    return result;
  } catch {
    return { problem: "unavailable" };
  }
}

// A retry imports its predecessor by fast-forward or a two-parent merge.
// Follow only that chain, never every old branch with the same ticket number.
function retrySources(root: string, stint: Stint, history: readonly Stint[]) {
  const sources: Stint[] = [];
  let current = stint;
  while (current.memoryBaseCommit || current.retryConflict) {
    const head = current.memoryBaseCommit;
    let tip = current.retryConflict?.tip ?? head;
    if (!tip) break;
    if (!current.retryConflict && head)
      try {
        const parents = execFileSync(
          "git",
          ["--no-replace-objects", "show", "-s", "--format=%P", head],
          { cwd: root, encoding: "utf8", stdio: "pipe" },
        )
          .trim()
          .split(" ");
        if (parents.length === 2 && parents[0] === current.baseCommit) tip = parents[1];
      } catch {
        break;
      }
    const source = history.find(
      (s) =>
        s.workItem === stint.workItem &&
        s.stage === stint.stage &&
        s.ticket === stint.ticket &&
        s.status !== "running" &&
        !s.ticketMerge &&
        isTicketWorktree(s.worktree) &&
        s.checkpointCommit === tip,
    );
    if (!source || source === stint || sources.includes(source)) break;
    sources.push(source);
    current = source;
  }
  return sources;
}

export async function verifiedTicketMerge(
  root: string,
  stint: Stint,
  before: string,
  commit: string,
  history: readonly Stint[],
) {
  const result = { state: "verified" as const, before, commit };
  const cleanup = (attempt: Stint) =>
    withRepoLock(root, () =>
      cleanupMergedTicket(
        root,
        attempt,
        result,
        (path) => !!stint.ticket && resolvedInWorktree(path, stint.workItem, stint.ticket),
      ),
    ).catch(() => "ownership" as const);
  const retained = await cleanup(stint);
  const retainedAttempts = [];
  const resourceMayRemain = (source: Stint) => {
    if (existsSync(source.worktree.path)) return true;
    try {
      return !!execFileSync("git", ["branch", "--list", source.worktree.branch], {
        cwd: root,
        encoding: "utf8",
      }).trim();
    } catch {
      return true;
    }
  };
  for (const source of retrySources(root, stint, history)) {
    const reason: TicketRetention | undefined = await cleanup(source);
    if (reason) retainedAttempts.push({ stintId: source.id, ...source.worktree, reason });
  }
  for (const source of history) {
    if (
      source.id !== stint.id &&
      source.workItem === stint.workItem &&
      source.stage === stint.stage &&
      source.ticket === stint.ticket &&
      source.status === "preparation-failed" &&
      source.dependencySetupStarted &&
      !source.checkpointCommit &&
      isTicketWorktree(source.worktree) &&
      !retainedAttempts.some((entry) => entry.stintId === source.id) &&
      resourceMayRemain(source)
    )
      retainedAttempts.push({ stintId: source.id, ...source.worktree, reason: "merge" as const });
  }
  return {
    ...result,
    ...(retained ? { retained } : {}),
    ...(retainedAttempts.length ? { retainedAttempts } : {}),
  };
}

export async function mergeFinishedTicket(
  root: string,
  path: string | undefined,
  stint: Stint,
  history: readonly Stint[],
  append: (entry: StintLogEntry) => void,
): Promise<MergeResult> {
  const { workItem: slug, ticket, worktree, checkpointCommit: tip } = stint;
  if (!ticket || !tip) throw new Error("Missing ticket checkpoint");
  const target = `stintwork/${slug}`;
  let problem: TicketConflict["problem"] = "unavailable";
  let attempted = false;
  let before: string | undefined;
  try {
    if (!path) throw new Error("Work item worktree unavailable");
    const item = { path, branch: target };
    before = await assertBranch(path, item.branch);
    if (conflictState(path)) {
      problem = "unfinished";
      throw new Error("A merge is already in progress");
    }
    // A fast-forward has no merge commit to recover the original target from.
    append({ type: "ticket_merge_started", at: new Date().toISOString(), before, tip });
    attempted = true;
    const commit = await mergeTicket(item, worktree, tip, before);
    if (!resolvedInWorktree(path, slug, ticket)) {
      problem = "unresolved";
      throw new Error(`Ticket ${ticket} is not resolved in ${path}`);
    }
    return verifiedTicketMerge(root, stint, before, commit, history);
  } catch (error) {
    let paths: string[] = [];
    try {
      const merge = conflictState(path);
      paths = merge?.unresolved ?? [];
      if (attempted && before && merge?.mainCommit === tip) {
        const indexDigest =
          path && paths.length
            ? await ticketMergeIndex(path, paths).catch(() => undefined)
            : undefined;
        return {
          state: "blocked",
          before,
          paths,
          error: String(error),
          conflict: {
            target,
            tip,
            problem: "unfinished",
            ...(indexDigest ? { indexDigest, resolution: { state: "waiting" as const } } : {}),
          },
        };
      }
    } catch {
      /* Preserve the original Git error if the worktree disappeared. */
    }
    return {
      state: "blocked",
      before,
      paths,
      problem: error instanceof TicketMergeError ? error.problem : problem,
      error: String(error),
    };
  }
}

type Completion = {
  endedAt: string;
  ticket: number;
  merge: () => Promise<void>;
};

/** Keep the Git writer independent of the five agent places. The log timestamp
 * has millisecond precision, so collect ties before selecting the next writer. */
export function ticketMergeQueue() {
  type Entry = Completion & { resolve: () => void; reject: (error: unknown) => void };
  const queues = new Map<string, Entry[]>();
  async function drain(slug: string, queue: Entry[]) {
    while (queue.length) {
      if (Date.parse(queue[0].endedAt) >= Date.now())
        await new Promise((resolve) => setTimeout(resolve, 1));
      queue.sort(compareCompletions);
      const entry = queue.shift();
      if (!entry) break;
      try {
        await entry.merge();
        entry.resolve();
      } catch (error) {
        entry.reject(error);
      }
    }
    queues.delete(slug);
  }
  return (slug: string, completion: Completion) =>
    new Promise<void>((resolve, reject) => {
      const queue = queues.get(slug);
      const entry = { ...completion, resolve, reject };
      if (queue) queue.push(entry);
      else {
        const first = [entry];
        queues.set(slug, first);
        void drain(slug, first);
      }
    });
}

function compareCompletions(a: { endedAt: string | null; ticket: number | null }, b: typeof a) {
  return (a.endedAt ?? "").localeCompare(b.endedAt ?? "") || (a.ticket ?? 0) - (b.ticket ?? 0);
}
