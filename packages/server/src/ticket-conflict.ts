// SPDX-License-Identifier: Apache-2.0
import {
  indexStints,
  ticketStintLimit,
  type TicketConflict,
  type RepoFiles,
  type Stint,
  type StintLiveMessage,
  type StintLogEntry,
} from "@stintwork/core";
import { randomUUID } from "node:crypto";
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
  available: (slug: string, ticket: number) => boolean;
  launch: (source: Stint, id: string) => Promise<void>;
}) {
  const timers = new Map<string, NodeJS.Timeout>();
  const checks = new Map<string, Promise<boolean>>();
  let closing = false;

  const starts = new Set<Promise<void>>();
  const waitingForPlace = new Map<string, string>();
  function watch(id: string, delay = 2000) {
    if (!delay) {
      clearTimeout(timers.get(id));
      timers.delete(id);
    }
    if (closing || timers.has(id)) return;
    // A commit or removal of an untracked file need not touch any watched tracker file.
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void verify(id).catch(options.warn);
      }, delay).unref(),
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
    if (result.state === "verified") {
      waitingForPlace.delete(stint.workItem);
      options.fill(stint.workItem);
    } else if (result.conflict && result.conflict.resolution?.state !== "running")
      watch(stint.id, result.conflict.resolution?.state === "waiting" ? 0 : 2000);
  }

  // Persist the reservation on the original merge before any asynchronous setup.
  // The work item's next-start intent still belongs to the authorized ticket sequence.
  function launch(source: Stint) {
    const prior = source.ticketMerge;
    if (prior?.state !== "blocked" || !prior.conflict) return;
    waitingForPlace.delete(source.workItem);
    const id = randomUUID();
    const conflict = prior.conflict;
    record(source, { ...prior, conflict: { ...conflict, resolution: { state: "running", id } } });
    const task = options
      .launch(source, id)
      .catch((error) => {
        const current = readStint(options.files, source.id)?.ticketMerge;
        const attempt = current?.state === "blocked" ? current.conflict?.resolution : undefined;
        if (
          attempt?.state !== "running" ||
          attempt.id !== id ||
          readStint(options.files, id)?.status === "running"
        )
          return;
        record(source, {
          ...prior,
          conflict: { ...conflict, resolution: { state: "failed", id, error: String(error) } },
        });
      })
      .catch(options.warn)
      .finally(() => starts.delete(task));
    starts.add(task);
  }

  // A peer's in-memory queue entry may have run while the conflict was open.
  // Re-read the oldest uncredited result after every write, under the same Git writer.
  async function resume(slug: string, id: string, retry?: string) {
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
        const attempt = prior.conflict.resolution;
        let resolution: TicketConflict["resolution"] = attempt;
        if (attempt?.state === "running") {
          const child = indexed.stints.find((s) => s.id === attempt.id);
          if (!child || child.cause?.ticketResolution?.stintId !== id || child.status === "running")
            break;
          const state =
            child.status === "stopped" || child.status === "interrupted"
              ? "abandoned"
              : child.status === "finished" && child.checkpointCommit
                ? "unverified"
                : "failed";
          const error =
            child.error ??
            child.handoffError ??
            (state === "failed" ? child.handoff?.unresolved : undefined);
          resolution = { state, id: attempt.id, ...(error ? { error } : {}) };
        }
        const result = await checkTicketConflict(
          path,
          slug,
          next.ticket,
          prior.before,
          prior.conflict,
        );
        if ("problem" in result) {
          if (
            !closing &&
            result.problem === "unfinished" &&
            (attempt?.state === "waiting" ||
              (retry && attempt && attempt.state !== "running" && attempt.id === retry)) &&
            indexed.stints.filter((s) => s.workItem === slug && s.status === "running").length <
              ticketStintLimit &&
            options.available(slug, next.ticket)
          ) {
            launch(next);
            break;
          }
          if (attempt?.state === "waiting") {
            if (result.problem === "unfinished") waitingForPlace.set(slug, id);
            else {
              // Manual work may have already ended the merge while all places were full.
              waitingForPlace.delete(slug);
              resolution = undefined;
            }
          }
          if (result.problem !== prior.conflict.problem || resolution !== attempt)
            record(next, {
              ...prior,
              conflict: { ...prior.conflict, problem: result.problem, resolution },
            });
          else watch(id);
          break;
        }
        if (attempt?.state === "running" && resolution?.state !== "unverified") {
          // A failed agent may have committed independently. Require explicit verification.
          record(next, { ...prior, conflict: { ...prior.conflict, resolution } });
          clearTimeout(timers.get(id));
          timers.delete(id);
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

  async function verify(id: string, retry?: string): Promise<boolean | undefined> {
    const pending = checks.get(id);
    if (pending) return retry ? pending.then(() => verify(id, retry)) : pending;
    const stint = readStint(options.files, id);
    if (
      closing ||
      !stint?.ticket ||
      !stint.endedAt ||
      stint.ticketMerge?.state !== "blocked" ||
      !stint.ticketMerge.conflict
    )
      return;
    const attempt = stint.ticketMerge.conflict.resolution;
    if (
      retry &&
      (!attempt ||
        attempt.state === "waiting" ||
        attempt.state === "running" ||
        attempt.id !== retry)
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
            verified = await resume(slug, id, retry);
          },
        });
        return verified;
      } finally {
        release();
      }
    })().finally(() => checks.delete(id));
    checks.set(id, task);
    const verified = await task;
    if (!retry) return verified;
    const current = readStint(options.files, id)?.ticketMerge;
    const next = current?.state === "blocked" && current.conflict?.resolution;
    return verified || (next && next.state !== "waiting" && next.id !== retry)
      ? verified
      : undefined;
  }

  return {
    verify,
    watch,
    placeFreed(slug: string) {
      const id = waitingForPlace.get(slug);
      if (id) watch(id, 0);
    },
    async stop() {
      closing = true;
      for (const timer of timers.values()) clearTimeout(timer);
      await Promise.allSettled(checks.values());
    },
    async drainStarts() {
      await Promise.allSettled(starts);
    },
  };
}
