// SPDX-License-Identifier: Apache-2.0
import { indexWorkItems, type Stint, type StintLogEntry } from "@stintwork/core";
import { assertBranch, mergeTicket } from "@stintwork/git";
import { conflictState } from "./conflict-state.js";
import { createNodeRepoFiles } from "./repo-files.js";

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

export function outstandingMerge<T extends Pick<Stint, "workItem" | "ticketMerge" | "ticket">>(
  stints: readonly T[],
  slug: string,
) {
  return stints.find(
    (stint) =>
      stint.workItem === slug && stint.ticketMerge && stint.ticketMerge.state !== "verified",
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
