// SPDX-License-Identifier: Apache-2.0
import { TicketRoundError } from "./ticket-round-error.js";
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { systemProcesses } from "@stintwork/agents";
import {
  type ProjectSnapshot,
  type StartIntent,
  type Stint,
  ticketAttempts,
  ticketStintLimit,
  isTicketWorktree,
} from "@stintwork/core";
import { assertBranch, ticketWorktree } from "@stintwork/git";
import { conflictState } from "./conflict-state.js";
import { verifyStintWorktree } from "./stint-history.js";
import { outstandingMerge, resolvedInWorktree } from "./ticket-merge.js";

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

function verifyRecoveryTicket(root: string, stint: Stint) {
  try {
    return verifyStintWorktree(root, stint);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "The logged worktree is not on this project's work item branch.")
        throw new TicketRoundError("wrong-worktree-branch", error.message);
      const prefix = "Cannot verify ownership of ticket worktree ";
      if (error.message.startsWith(prefix))
        throw new TicketRoundError(
          "unverifiable-worktree-ownership",
          error.message,
          error.message.slice(prefix.length),
        );
    }
    throw error;
  }
}

function ancestor(path: string, commit: string, head: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    throw new TicketRoundError("invalid-commit", "Invalid recorded commit");
  try {
    git(path, "merge-base", "--is-ancestor", commit, head);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return false;
    throw error;
  }
  return true;
}

// The checkpoint and the end of the log are separate writes. Never sweep
// later edits into a second checkpoint for the same ending.
export function recoveredCheckpoint(
  stint: Pick<
    Stint,
    "worktree" | "id" | "ticket" | "workItem" | "baseCommit" | "cause" | "retryConflict"
  >,
) {
  const { path } = stint.worktree;
  const prefix = `Checkpoint: stint ${stint.id}; work item ${stint.workItem}; ticket ${stint.ticket}; `;
  const commits = git(
    path,
    "log",
    "--format=%H",
    "--fixed-strings",
    `--grep=${prefix}`,
    `${stint.baseCommit}..HEAD`,
  );
  if (!commits) return;
  if (
    commits !== git(path, "rev-parse", "HEAD") ||
    !git(path, "show", "-s", "--format=%s", "HEAD").startsWith(prefix)
  )
    throw new TicketRoundError(
      "ambiguous-checkpoint",
      `Ambiguous checkpoint for stint ${stint.id}`,
      String(stint.id),
    );
  const resolution = stint.cause?.ticketResolution ?? stint.retryConflict;
  if (
    resolution &&
    git(path, "show", "-s", "--format=%P", "HEAD") !== `${stint.baseCommit} ${resolution.tip}`
  )
    throw new TicketRoundError(
      "merge-parent-mismatch",
      `Unexpected merge parents for stint ${stint.id}`,
      String(stint.id),
    );
  return commits;
}

function verifyAuthorization(
  intent: StartIntent,
  history: Stint[],
  tickets: Set<number>,
  path: string,
) {
  const { scope, ticket, state } = intent;
  if (!ticket) throw new TicketRoundError("missing-authorized-ticket", "Missing authorized ticket");
  const members =
    scope?.kind === "round" ? scope.tickets : scope?.kind === "ticket" ? [scope.ticket] : [ticket];
  if (!members.includes(ticket) || members.some((n) => !tickets.has(n)))
    throw new TicketRoundError(
      "scope-mismatch",
      "The recorded scope does not match the work item's tickets",
    );
  const attempt = intent.attempts.at(-1);
  const id = intent.stintId ?? attempt?.id;
  const started = history.find((s) => s.id === id);
  if (
    state === "started" ||
    state === "superseded" ||
    (started && (state === "starting" || state === "uncertain"))
  ) {
    if (
      !started ||
      started.ticket !== ticket ||
      started.cause?.ticketResolution ||
      (state !== "superseded" &&
        (attempt?.id !== id ||
          started.cause?.stage !== intent.cause.stage ||
          started.cause.commit !== intent.cause.commit ||
          started.agent !== intent.agent))
    )
      throw new TicketRoundError(
        "ticket-stint-mismatch",
        `Cannot match ticket ${ticket} to authorized stint ${id}`,
        String(ticket),
        String(id),
      );
  }
  if (started?.ticketScope && !isDeepStrictEqual(started.ticketScope, scope))
    throw new TicketRoundError(
      "scope-changed",
      `Ticket scope changed since stint ${id} started`,
      String(id),
    );
  if ((state === "starting" || state === "uncertain") && !started) {
    if (!attempt || attempt.marker !== `stintwork-${attempt.id}`)
      throw new TicketRoundError("unverifiable-reservation", "Unverifiable start reservation");
    const tree = ticketWorktree(path, intent.workItem, ticket, attempt.id);
    if (systemProcesses.read().some((row) => row.command.includes(`stintwork-${attempt.id}`)))
      throw new TicketRoundError(
        "ticket-writer-unknown",
        `Cannot rule out an existing writer for ticket ${ticket}`,
        String(ticket),
      );
    if (
      lstatSync(tree.path, { throwIfNoEntry: false }) ||
      git(path, "for-each-ref", "--format=%(refname)", `refs/heads/${tree.branch}`)
    )
      throw new TicketRoundError(
        "missing-reservation-log",
        `Reserved branch ${tree.branch} has no matching stint log`,
        String(tree.branch),
      );
  }
}

// Called under the work item owner, after all old processes have stopped.
// Check the entire set before allowing even the first replacement writer.
export async function inspectTicketRound(
  root: string,
  path: string,
  item: ProjectSnapshot["workItems"][number],
  history: Stint[],
  intent: StartIntent | undefined,
) {
  const slug = item.slug;
  if (!item.stage) throw new TicketRoundError("missing-implement-stage", "Missing Implement stage");
  const head = await assertBranch(path, `stintwork/${slug}`);
  const tickets = new Set(item.tickets.map((t) => t.number));
  if (intent?.ticket) verifyAuthorization(intent, history, tickets, path);
  else if (history.some((s) => s.ticketScope))
    throw new TicketRoundError("missing-authorization", "Missing ticket authorization");
  const open = history.filter((s) => s.status === "running");
  const reserved =
    intent?.ticket &&
    ["starting", "uncertain", "ready"].includes(intent.state) &&
    !history.some((s) => s.id === intent.attempts.at(-1)?.id);
  if (
    open.length + Number(!!reserved) > ticketStintLimit ||
    (reserved && open.some((s) => s.ticket === intent.ticket)) ||
    new Set(open.map((s) => s.ticket)).size !== open.length
  )
    throw new TicketRoundError(
      "overlapping-reservations",
      "Overlapping or excess ticket reservations",
    );
  const attempts = ticketAttempts(history, item.stage);
  const next = outstandingMerge(history, slug);
  const conflict = next?.ticketMerge?.state === "blocked" ? next.ticketMerge.conflict : undefined;
  const attempt = conflict?.resolution;
  if (
    next &&
    (!attempt || attempt.state === "waiting") &&
    history.some((s) => s.cause?.ticketResolution?.stintId === next.id)
  )
    throw new TicketRoundError(
      "conflict-stint-exists",
      `A resolution stint already exists for ticket ${next.ticket}`,
      String(next.ticket),
    );
  if (attempt && attempt.state !== "waiting") {
    const child = history.find((s) => s.id === attempt.id);
    if (
      !child &&
      attempt.state === "running" &&
      systemProcesses.read().some((row) => row.command.includes(`stintwork-${attempt.id}`))
    )
      throw new TicketRoundError(
        "conflict-writer-unknown",
        `Cannot rule out a live resolution writer for ${attempt.id}`,
        String(attempt.id),
      );
    if (
      child &&
      (child.cause?.ticketResolution?.stintId !== next?.id ||
        child.cause.ticketResolution.tip !== conflict?.tip ||
        child.ticket !== next?.ticket)
    )
      throw new TicketRoundError(
        "conflict-merge-mismatch",
        `Conflict attempt ${attempt.id} names another merge`,
        String(attempt.id),
      );
  }
  for (const stint of open) {
    if (!stint.ticket || !tickets.has(stint.ticket))
      throw new TicketRoundError(
        "missing-stint-ticket",
        `Missing ticket for stint ${stint.id}`,
        String(stint.id),
      );
    if (stint.ticketScope && !isDeepStrictEqual(stint.ticketScope, intent?.scope))
      throw new TicketRoundError(
        "scope-changed",
        `Ticket scope changed since stint ${stint.id} started`,
        String(stint.id),
      );
    if (!stint.cause?.ticketResolution && attempts.get(stint.ticket)?.id !== stint.id)
      throw new TicketRoundError(
        "outdated-attempt",
        `Stint ${stint.id} is not the latest attempt for ticket ${stint.ticket}`,
        String(stint.id),
        String(stint.ticket),
      );
    const tree = verifyRecoveryTicket(root, stint);
    if (!ancestor(path, stint.baseCommit, head))
      throw new TicketRoundError(
        "base-not-in-branch",
        `Ticket ${stint.ticket} base is missing from ${path}`,
        String(stint.ticket),
        String(path),
      );
    const finalizing = stint.recovery?.progress?.phase === "finalization";
    const checkpoint = recoveredCheckpoint(stint);
    if (checkpoint && !finalizing)
      throw new TicketRoundError(
        "checkpoint-exists",
        `Stint ${stint.id} already checkpointed at ${checkpoint}`,
        String(stint.id),
        String(checkpoint),
      );
    if (stint.cause?.ticketResolution) {
      if (
        attempt?.state !== "running" ||
        attempt.id !== stint.id ||
        tree !== path ||
        next?.ticketMerge?.state !== "blocked" ||
        next.ticketMerge.before !== stint.baseCommit ||
        (!checkpoint &&
          (head !== stint.baseCommit || conflictState(path)?.mainCommit !== conflict?.tip))
      )
        throw new TicketRoundError(
          "unverifiable-conflict-merge",
          `Cannot verify the open merge for resolution stint ${stint.id}`,
          String(stint.id),
        );
    } else {
      const merge = conflictState(tree);
      if (
        !isTicketWorktree(stint.worktree) ||
        (merge &&
          (merge.mainCommit !== stint.retryConflict?.tip ||
            git(tree, "rev-parse", "HEAD") !== stint.baseCommit))
      )
        throw new TicketRoundError(
          "unverifiable-isolated-worktree",
          `Cannot verify isolated ticket worktree ${tree}`,
          String(tree),
        );
    }
  }
  for (const [number, stint] of attempts) {
    const result = stint.ticketMerge;
    if (result?.state !== "verified") continue;
    if (
      !stint.checkpointCommit ||
      !ancestor(path, stint.checkpointCommit, result.commit) ||
      !ancestor(path, result.before, result.commit) ||
      !ancestor(path, result.commit, head) ||
      !resolvedInWorktree(path, slug, number)
    )
      throw new TicketRoundError(
        "unconfirmed-recorded-merge",
        `Cannot confirm the recorded merge of ticket ${number} in ${path}`,
        String(number),
        String(path),
      );
  }
  for (const stint of history) {
    const result = stint.ticketMerge;
    if (!result || result.state === "verified") continue;
    if (
      !stint.ticket ||
      !stint.checkpointCommit ||
      !stint.endedAt ||
      !Number.isFinite(Date.parse(stint.endedAt)) ||
      !tickets.has(stint.ticket) ||
      attempts.get(stint.ticket)?.id !== stint.id ||
      open.some((s) => !s.cause?.ticketResolution && s.ticket === stint.ticket) ||
      (result.state === "blocked" && next !== stint)
    )
      throw new TicketRoundError(
        "ambiguous-pending-merge",
        `Ambiguous pending merge for stint ${stint.id}`,
        String(stint.id),
      );
    if (result.state === "blocked") continue;
    if (result.before && (next !== stint || !ancestor(path, result.before, head)))
      throw new TicketRoundError(
        "unverifiable-original-branch",
        `Cannot verify the original work item branch for ticket ${stint.ticket}`,
        String(stint.ticket),
      );
    if (ancestor(path, stint.checkpointCommit, head)) {
      if (next !== stint || !resolvedInWorktree(path, slug, stint.ticket))
        throw new TicketRoundError(
          "unconfirmed-merge-order",
          `Cannot confirm landing order or resolution for ticket ${stint.ticket}`,
          String(stint.ticket),
        );
      continue;
    }
    const tree = verifyRecoveryTicket(root, stint);
    await assertBranch(tree, stint.worktree.branch, stint.checkpointCommit);
    if (!ancestor(path, stint.baseCommit, head) || !resolvedInWorktree(tree, slug, stint.ticket))
      throw new TicketRoundError(
        "unverifiable-checkpoint",
        `Cannot verify checkpoint for ticket ${stint.ticket} in ${tree}`,
        String(stint.ticket),
        String(tree),
      );
  }
  return next;
}
