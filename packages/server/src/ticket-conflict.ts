// SPDX-License-Identifier: Apache-2.0
import {
  indexStints,
  type RepoFiles,
  type Stint,
  type StintLiveMessage,
  type StintLogEntry,
} from "@stintwork/core";
import { join } from "node:path";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import { appendStintLog, readStint, verifyStintWorktree } from "./stint-history.js";
import {
  checkTicketConflict,
  mergeFinishedTicket,
  outstandingMerge,
  type ticketMergeQueue,
} from "./ticket-merge.js";
import type { ProjectFilesReader } from "./work-item-files.js";

type MergeEntry = Extract<StintLogEntry, { type: "ticket_merge" }>;

export function ticketConflictRecovery(options: {
  root: string;
  files: RepoFiles;
  readProjectFiles: ProjectFilesReader;
  enqueue: ReturnType<typeof ticketMergeQueue>;
  claim: (slug: string) => () => void;
  broadcast: (message: StintLiveMessage) => void;
  refresh: () => void;
  fill: (slug: string) => void;
  warn: (error: unknown) => void;
}) {
  const timers = new Map<string, NodeJS.Timeout>();
  const checks = new Map<string, Promise<boolean>>();
  let closing = false;

  function watch(id: string) {
    if (closing || timers.has(id)) return;
    // A commit or removal of an untracked file need not touch any watched tracker file.
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void verify(id).catch(options.warn);
      }, 2000).unref(),
    );
  }

  function record(stint: Stint, result: MergeEntry["result"]) {
    const relative = `.stintwork/local/stints/${stint.id}.jsonl`;
    const text = options.files.read(relative);
    if (!text) throw new Error("Ticket merge history unavailable");
    const entry: MergeEntry = { type: "ticket_merge", at: new Date().toISOString(), result };
    appendStintLog(join(options.root, relative), entry);
    options.broadcast({
      type: "stint",
      stintId: stint.id,
      workItem: stint.workItem,
      sequence: text.split("\n").filter(Boolean).length + 1,
      entry,
    });
    options.refresh();
    if (result.state === "verified") options.fill(stint.workItem);
    else if (result.conflict) watch(stint.id);
  }

  // A peer's in-memory queue entry may have run while the conflict was open.
  // Re-read the oldest uncredited result after every write, under the same Git writer.
  async function resume(slug: string, id: string) {
    // Completions received during verification still have their own queued callbacks.
    let waiting: Set<string> | undefined;
    while (!closing) {
      const project = options.readProjectFiles();
      const indexed = indexStints(project.files);
      const next = outstandingMerge(indexed.stints, slug);
      if (!next?.ticket || !next.checkpointCommit || indexed.warnings.length) break;
      const snapshot = resolveProjectSnapshot(project, undefined, indexed);
      const item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (
        !item ||
        item.github ||
        item.merged ||
        item.stage !== next.stage ||
        snapshot.workflows[item.workflow].stages.find((s) => s.id === item.stage)?.column !==
          "implement"
      )
        break;
      const path = project.worktreePaths.get(slug);
      const prior = next.ticketMerge;
      if (!waiting) {
        if (
          next.id !== id ||
          prior?.state !== "blocked" ||
          !prior.before ||
          prior.conflict?.tip !== next.checkpointCommit
        )
          break;
        const result = await checkTicketConflict(
          path,
          slug,
          next.ticket,
          prior.before,
          prior.conflict,
        );
        if ("problem" in result) {
          if (result.problem !== prior.conflict.problem)
            record(next, { ...prior, conflict: { ...prior.conflict, problem: result.problem } });
          else watch(id);
          break;
        }
        record(next, { state: "verified", before: prior.before, commit: result.commit });
        waiting = new Set(
          indexed.stints
            .filter((s) => s.workItem === slug && s.ticketMerge?.state === "pending")
            .map((s) => s.id),
        );
      } else {
        if (!waiting.delete(next.id) || prior?.state !== "pending" || next.status !== "finished")
          break;
        try {
          verifyStintWorktree(options.root, next);
        } catch (error) {
          record(next, { state: "blocked", paths: [], error: String(error) });
          break;
        }
        const result = await mergeFinishedTicket(
          path,
          slug,
          next.ticket,
          next.worktree,
          next.checkpointCommit,
        );
        record(next, result);
        if (result.state !== "verified") break;
      }
    }
    return waiting !== undefined;
  }

  async function verify(id: string) {
    const pending = checks.get(id);
    if (pending) return pending;
    const stint = readStint(options.files, id);
    if (
      closing ||
      !stint?.ticket ||
      !stint.endedAt ||
      stint.ticketMerge?.state !== "blocked" ||
      !stint.ticketMerge.conflict
    )
      return;
    const { workItem: slug, ticket, endedAt } = stint;
    clearTimeout(timers.get(id));
    timers.delete(id);
    const task = (async () => {
      const release = options.claim(slug);
      try {
        let verified = false;
        await options.enqueue(slug, {
          endedAt,
          ticket,
          merge: async () => {
            verified = await resume(slug, id);
          },
        });
        return verified;
      } finally {
        release();
      }
    })().finally(() => checks.delete(id));
    checks.set(id, task);
    return task;
  }

  return {
    verify,
    watch,
    async stop() {
      closing = true;
      for (const timer of timers.values()) clearTimeout(timer);
      await Promise.allSettled(checks.values());
    },
  };
}
