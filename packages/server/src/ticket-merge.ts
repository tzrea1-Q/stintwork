// SPDX-License-Identifier: Apache-2.0
import {
  CoreTextError,
  indexWorkItems,
  pausedTickets,
  type ProjectSnapshot,
  type Stint,
  type StintLogEntry,
  type TicketConflict,
  ticketAttempts,
} from "@stintwork/core";
import { execFileSync } from "node:child_process";
import { verifyStintWorktree } from "./stint-history.js";
import {
  assertBranch,
  cleanupMergedTicket,
  withRepoLock,
  mergeTicket,
  ticketMergeIndex,
  verifyTicketMerge,
} from "@stintwork/git";
import { conflictState } from "./conflict-state.js";
import { createNodeRepoFiles } from "./repo-files.js";

// Keep the tracker status visible, but withhold resolution for scheduling
// until the ticket branch has been merged and verified.
export function ticketsForSelection(
  item: ProjectSnapshot["workItems"][number],
  stage = item.stage,
) {
  if (item.github || !stage) return item.tickets;
  const attempts = ticketAttempts(item.stints, stage);
  if (!attempts.size) return item.tickets;
  return item.tickets.map((ticket) => {
    if (!ticket.resolved) return ticket;
    const attempt = attempts.get(ticket.number);
    return attempt && attempt.ticketMerge?.state !== "verified"
      ? { ...ticket, resolved: false }
      : ticket;
  });
}

// A new authorization for all tickets or a round does not retry a failure.
export function ticketsForDispatch(item: ProjectSnapshot["workItems"][number], stage = item.stage) {
  const tickets = ticketsForSelection(item, stage);
  if (!stage || item.github) return tickets;
  const paused = pausedTickets(item.stints, stage);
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
  if (
    !stint.checkpointCommit ||
    git("rev-parse", "HEAD") !== stint.checkpointCommit ||
    conflictState(path) ||
    git("status", "--porcelain")
  )
    throw new CoreTextError({ code: "brief.retryUnsafe", params: { path } });
  return stint.checkpointCommit;
}

type MergeResult = Extract<StintLogEntry, { type: "ticket_merge" }>["result"];

export async function checkTicketConflict(
  path: string | undefined,
  slug: string,
  ticket: number,
  before: string,
  conflict: TicketConflict,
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

export async function verifiedTicketMerge(
  root: string,
  stint: Stint,
  before: string,
  commit: string,
) {
  const result = { state: "verified" as const, before, commit };
  const retained = await withRepoLock(root, () =>
    cleanupMergedTicket(
      root,
      stint,
      result,
      (path) => !!stint.ticket && resolvedInWorktree(path, stint.workItem, stint.ticket),
    ),
  ).catch(() => "ownership" as const);
  return retained ? { ...result, retained } : result;
}

export async function mergeFinishedTicket(
  root: string,
  path: string | undefined,
  stint: Stint,
  append: (entry: StintLogEntry) => void,
): Promise<MergeResult> {
  const { workItem: slug, ticket, worktree, checkpointCommit: tip } = stint;
  if (!ticket || !tip) throw new Error("Missing ticket checkpoint");
  const target = `stintwork/${slug}`;
  let attempted = false;
  let before: string | undefined;
  try {
    if (!path) throw new Error("Work item worktree unavailable");
    const item = { path, branch: target };
    before = await assertBranch(path, item.branch);
    if (conflictState(path)) throw new Error("A merge is already in progress");
    // A fast-forward has no merge commit to recover the original target from.
    append({ type: "ticket_merge_started", at: new Date().toISOString(), before, tip });
    attempted = true;
    const commit = await mergeTicket(item, worktree, tip, before);
    if (!resolvedInWorktree(path, slug, ticket))
      throw new Error(`Ticket ${ticket} is not resolved in ${path}`);
    return verifiedTicketMerge(root, stint, before, commit);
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
    return { state: "blocked", before, paths, error: String(error) };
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
