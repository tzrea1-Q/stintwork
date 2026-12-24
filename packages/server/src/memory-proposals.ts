// SPDX-License-Identifier: Apache-2.0
import {
  errorText,
  coreTextWire,
  coreText,
  deriveAttentionItems,
  deriveMemoryProposals,
  indexStints,
  isProjectMemoryPath,
  type ProjectSnapshot,
  type RepoFiles,
  type ReviewDecision,
  type Stint,
} from "@stintwork/core";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { checkpointChangedPaths, checkpointFileDiff } from "@stintwork/git";
import type { Hono } from "hono";
import { saveWorkItemReview } from "./review-writes.js";
import type { ProjectFilesReader } from "./work-item-files.js";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import {
  gateClosingSet,
  memoryBase,
  memoryGroupConflict,
  resolutionChanges,
} from "./close-stage-proposals.js";

export async function decideMemoryProposals(
  worktree: string,
  slug: string,
  entries: { id: string; status: "accepted" | "rejected"; reason: string }[],
  rejections: { path: string; baseCommit: string }[],
) {
  let by = "Developer";
  try {
    by =
      (
        await promisify(execFile)("git", ["config", "--get", "user.name"], {
          cwd: worktree,
          encoding: "utf8",
        })
      ).stdout.trim() || by;
  } catch (error) {
    if ((error as { code?: number }).code !== 1) throw error;
  }
  const at = new Date().toISOString();
  const decisions: ReviewDecision[] = entries.map((entry) => ({
    ...entry,
    kind: "memory-proposal",
    by,
    at,
  }));
  const commit = await saveWorkItemReview(worktree, slug, decisions, rejections);
  return { decisions, commit };
}

export function createMemoryProposalReader(root: string) {
  const changes = new Map<string, { path: string; diff: string }[]>();
  return (
    files: RepoFiles,
    snapshot: ProjectSnapshot,
    stints: readonly Stint[] = indexStints(files).stints,
  ) => {
    for (const item of snapshot.workItems) {
      item.memoryProposals = [];
      item.memoryProposalError = snapshot.warnings.find(
        ({ path }) => path === `.scratch/${item.slug}/review.yaml`,
      )?.message;
      for (const stint of stints) {
        if (stint.workItem !== item.slug || stint.status === "running" || !stint.checkpointCommit)
          continue;
        const key = JSON.stringify([
          stint.id,
          memoryBase(stint),
          stint.checkpointCommit,
          stint.cause?.ticketResolution?.tip,
          stint.cause?.mergeConflicts?.mainCommit,
          stint.cause?.ticketResolution && stint.brief.changedPaths,
        ]);
        try {
          let diff = changes.get(key);
          if (!diff) {
            const resolution = resolutionChanges(root, stint);
            diff = checkpointChangedPaths(root, memoryBase(stint), stint.checkpointCommit)
              .filter((path) => isProjectMemoryPath(path) && (!resolution || resolution.has(path)))
              .map((path) => ({
                path,
                diff: checkpointFileDiff(
                  root,
                  memoryBase(stint),
                  stint.checkpointCommit as string,
                  path,
                ),
              }));
            changes.set(key, diff);
          }
          item.memoryProposals.push(
            ...deriveMemoryProposals(
              { ...stint, baseCommit: memoryBase(stint) },
              diff,
              item.reviewDecisions,
            ),
          );
        } catch (error) {
          item.memoryProposalError = `Cannot derive memory proposals: ${String(error)}`;
          snapshot.warnings.push({
            path: `.stintwork/local/stints/${stint.id}.jsonl`,
            message: item.memoryProposalError,
          });
        }
      }
    }
    snapshot.attentionItems = deriveAttentionItems(snapshot);
  };
}

export function addMemoryProposalRoutes(
  app: Hono,
  root: string,
  readProjectFiles: ProjectFilesReader,
  refresh: () => void,
  isStintActive: (slug: string) => boolean,
  writing: Set<string>,
  getSnapshot?: () => ProjectSnapshot,
) {
  const readProposals = createMemoryProposalReader(root);
  app.post("/api/work-items/:slug/memory-proposals/group-decision", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-request" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      !("path" in body) ||
      typeof body.path !== "string" ||
      !("hash" in body) ||
      typeof body.hash !== "string" ||
      !("status" in body) ||
      (body.status !== "accepted" && body.status !== "rejected")
    )
      return context.json({ code: "invalid-request" }, 400);
    const slug = context.req.param("slug");
    const project = readProjectFiles();
    const snapshot = resolveProjectSnapshot(project, getSnapshot);
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    const worktree = project.worktreePaths.get(slug);
    if (!item || !worktree || item.activeStint || isStintActive(slug) || writing.has(slug))
      return context.json({ code: "memory-unavailable" }, 409);
    const stints = indexStints(project.files).stints;
    const closing = gateClosingSet(item, snapshot.workflows, stints, worktree);
    const group = closing.groups.find((entry) => entry.path === body.path);
    if (!group || group.proposals.length < 2 || group.hash !== body.hash)
      return context.json({ code: "proposals-changed", path: body.path }, 409);
    if (
      body.status === "rejected" &&
      memoryGroupConflict(
        worktree,
        item,
        stints.filter((stint) => closing.stints.some(({ id }) => id === stint.id)),
        group,
      )
    )
      return context.json({ code: "memory-file-conflict", path: body.path }, 409);
    const proposals = group.proposals.filter((proposal) => !proposal.decided);
    if (!proposals.length) return context.json({ code: "proposals-changed", path: body.path }, 409);
    writing.add(slug);
    try {
      const entries = proposals.map((proposal) => ({
        id: `memory-proposal:${JSON.stringify([proposal.stintId, proposal.path])}`,
        status: body.status as "accepted" | "rejected",
        reason: "",
      }));
      const first = stints.find((stint) => stint.id === group.proposals[0].stintId);
      if (!first) return context.json({ code: "proposals-changed", path: body.path }, 409);
      const { decisions } = await decideMemoryProposals(
        worktree,
        slug,
        entries,
        body.status === "rejected" ? [{ path: group.path, baseCommit: memoryBase(first) }] : [],
      );
      refresh();
      return context.json({ decisions });
    } catch (error) {
      refresh();
      return context.json({ code: "memory-failed", reason: String(error) }, 409);
    } finally {
      writing.delete(slug);
    }
  });
  app.post("/api/work-items/:slug/memory-proposals/decision", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
        403,
      );
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json(coreTextWire({ reason: coreText({ code: "server.jsonMemory" }) }), 400);
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.json(coreTextWire({ reason: coreText({ code: "server.invalidJson" }) }), 400);
    }
    if (
      !body ||
      typeof body !== "object" ||
      !("id" in body) ||
      typeof body.id !== "string" ||
      !("status" in body) ||
      (body.status !== "accepted" && body.status !== "rejected") ||
      ("reason" in body && typeof body.reason !== "string")
    )
      return context.json(
        coreTextWire({ reason: coreText({ code: "memory.chooseDecision" }) }),
        400,
      );
    const slug = context.req.param("slug");
    const reason = "reason" in body ? String(body.reason).trim() : "";
    const status = body.status as "accepted" | "rejected";
    const project = readProjectFiles();
    if (project.warnings.some(({ path }) => path === ".git"))
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.branchesUnavailable" }) }),
        503,
      );
    const snapshot = resolveProjectSnapshot(project, getSnapshot);
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    if (!item)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.workItemNotFound" }) }),
        404,
      );
    if (item.activeStint || isStintActive(slug) || writing.has(slug))
      return context.json(coreTextWire({ reason: coreText({ code: "memory.activeWrite" }) }), 409);
    if (snapshot.warnings.some(({ path }) => path === `.scratch/${slug}/review.yaml`))
      return context.json(
        coreTextWire({ reason: coreText({ code: "memory.validReviewRequired" }) }),
        409,
      );
    const previous = item.reviewDecisions?.find(
      (entry) => entry.kind === "memory-proposal" && entry.id === body.id,
    );
    if (previous && previous.status !== "open") {
      if (previous.status !== status || previous.reason !== reason)
        return context.json(
          coreTextWire({ reason: coreText({ code: "memory.alreadyDecided" }) }),
          409,
        );
      refresh();
      return context.json(coreTextWire({ decision: previous }));
    }
    readProposals(project.files, snapshot);
    const proposal = item.memoryProposals?.find((entry) => entry.id === body.id);
    if (!proposal)
      return context.json(coreTextWire({ reason: coreText({ code: "memory.notFound" }) }), 404);
    const worktree = project.worktreePaths.get(slug);
    if (!worktree)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.worktreeUnavailable" }) }),
        409,
      );
    writing.add(slug);
    try {
      const { decisions, commit } = await decideMemoryProposals(
        worktree,
        slug,
        [{ id: proposal.id, status, reason }],
        status === "rejected" ? [{ path: proposal.path, baseCommit: proposal.baseCommit }] : [],
      );
      refresh();
      return context.json(coreTextWire({ decision: decisions[0], commit }));
    } catch (error) {
      refresh();
      return context.json(coreTextWire({ reason: errorText(error, true) }), 409);
    } finally {
      writing.delete(slug);
    }
  });
}
