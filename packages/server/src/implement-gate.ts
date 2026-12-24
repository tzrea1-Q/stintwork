// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import {
  gateStints,
  stageHistory,
  implementTicketGate,
  indexWorkItems,
  type GateWorkItem,
  type Stint,
  type WorkflowDefinitions,
  isTicketWorktree,
} from "@stintwork/core";
import { conflictState } from "./conflict-state.js";

// A recorded merge can outlive a rewrite of the work item branch. Check all
// recorded results against the same HEAD, even after ticket worktrees are gone.
export function readImplementGate(
  item: GateWorkItem,
  workflows: WorkflowDefinitions,
  path: string | undefined,
  stints: readonly Stint[],
) {
  const gate = implementTicketGate(item, workflows);
  if (!gate || gate.blocker) return;
  item.ticketEvidenceMissing = true;
  if (!path) return;
  const git = (...args: string[]) =>
    execFileSync("git", ["--no-replace-objects", ...args], {
      cwd: path,
      encoding: "utf8",
      stdio: "pipe",
    });
  try {
    if (conflictState(path) || git("branch", "--show-current").trim() !== `stintwork/${item.slug}`)
      return;
    const head = git("rev-parse", "--verify", "HEAD").trim();
    const history = gateStints(item, workflows);
    const commits = history.flatMap(({ ticketMerge, checkpointCommit }) =>
      ticketMerge?.state === "verified"
        ? [ticketMerge.before, ticketMerge.commit, checkpointCommit ?? ""]
        : [],
    );
    if (
      !commits.length ||
      commits.some((commit) => !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) ||
      git("rev-list", "-1", ...new Set(commits), "--not", head, "--").trim()
    )
      return;

    // Tickets resolved before this visit need no new stint. A status edit
    // during a limited authorization must not stand in for a missing merge.
    const previous = item.tickets.filter((ticket) => !gate.attempts.has(ticket.number));
    const baseline = stageHistory(item, workflows)
      .reverse()
      .find((s) => s.resolvedBeforeImplement)?.resolvedBeforeImplement;
    if (baseline) {
      if (!previous.every((ticket) => baseline.includes(ticket.number))) return;
      delete item.ticketEvidenceMissing;
      return head;
    }
    const first = history.find((s) => isTicketWorktree(s.worktree));
    const base = stints.find((s) => s.id === first?.id)?.baseCommit;
    if (!base || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) return;
    const prefix = `.scratch/${item.slug}/issues/`;
    const original = new Map<number, string>();
    for (const file of git("ls-tree", "-r", "--name-only", "-z", base, "--", prefix).split("\0")) {
      const match = /^([0-9]{2,})-[^/]+\.md$/.exec(file.slice(prefix.length));
      if (!match) continue;
      const number = Number(match[1]);
      if (!item.tickets.some((ticket) => ticket.number === number)) return;
      original.set(number, file);
    }
    if (previous.length) {
      const { workItems } = indexWorkItems({
        list: () =>
          [...original].filter(([number]) => !gate.attempts.has(number)).map(([, file]) => file),
        read: (file) => git("show", `${base}:${file}`),
      });
      if (
        !previous.every((ticket) =>
          workItems[0]?.tickets.some((entry) => entry.number === ticket.number && entry.resolved),
        )
      )
        return;
    }
    delete item.ticketEvidenceMissing;
    return head;
  } catch {
    // Missing objects, branches and tracker files all leave the gate blocked.
  }
}
