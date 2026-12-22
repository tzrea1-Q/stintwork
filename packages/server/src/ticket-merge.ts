// SPDX-License-Identifier: Apache-2.0
import {
  indexWorkItems,
  type ProjectSnapshot,
  type Stint,
  type StintLogEntry,
  type StintSummary,
} from "@stintwork/core";
import { assertBranch, mergeTicket } from "@stintwork/git";
import { conflictState } from "./conflict-state.js";
import { createNodeRepoFiles } from "./repo-files.js";

// Stint history is newest first. An earlier verified attempt cannot vouch
// for a ticket that has since been reopened and started again.
export function ticketAttempts(stints: readonly StintSummary[], stage: string) {
  const attempts = new Map<number, StintSummary>();
  for (const stint of stints) {
    if (
      stint.stage === stage &&
      stint.ticket !== null &&
      stint.worktree?.branch.startsWith("stintwork-tickets/") &&
      !attempts.has(stint.ticket)
    )
      attempts.set(stint.ticket, stint);
  }
  return attempts;
}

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

export async function mergeFinishedTicket(
  path: string | undefined,
  slug: string,
  ticket: number,
  worktree: Stint["worktree"],
  tip: string,
): Promise<Extract<StintLogEntry, { type: "ticket_merge" }>["result"]> {
  let before: string | undefined;
  try {
    if (!path) throw new Error("Work item worktree unavailable");
    const item = { path, branch: `stintwork/${slug}` };
    before = await assertBranch(path, item.branch);
    if (conflictState(path)) throw new Error("A merge is already in progress");
    const commit = await mergeTicket(item, worktree, tip, before);
    if (!resolvedInWorktree(path, slug, ticket))
      throw new Error(`Ticket ${ticket} is not resolved in ${path}`);
    return { state: "verified", before, commit };
  } catch (error) {
    let paths: string[] = [];
    try {
      paths = conflictState(path)?.unresolved ?? [];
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
