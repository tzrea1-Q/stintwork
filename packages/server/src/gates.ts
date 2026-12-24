// SPDX-License-Identifier: Apache-2.0

import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { commitWorkItemReview, withRepoLock } from "@stintwork/git";
import { promisify } from "node:util";
import type { ProjectSnapshot } from "@stintwork/core";
import {
  approvalReopenState,
  coreText,
  coreTextWire,
  errorText,
  failedChecksApproval,
  type GateRecord,
  gateReadiness,
  indexStints,
  recordReviewDecision,
  remainingReview,
  parseReviewDecisions,
  workflowGate,
} from "@stintwork/core";
import type { Hono } from "hono";
import { confirmsUnresolvedItems, gateClosingSet } from "./close-stage-proposals.js";
import { readImplementGate } from "./implement-gate.js";
import { outstandingMerge } from "./ticket-merge.js";
import { conflictState } from "./conflict-state.js";
import { createMemoryProposalReader } from "./memory-proposals.js";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import type { ReviewEvidenceReader } from "./review-evidence.js";
import type { ProjectFilesReader } from "./work-item-files.js";
import { assertWorkflowUnchanged, saveWorkItemWorkflow } from "./workflow-writes.js";

const execute = promisify(execFile);

export function addGateRoutes(
  app: Hono,
  readProjectFiles: ProjectFilesReader,
  root: string,
  refresh: () => void,
  isStintActive: (slug: string) => boolean,
  writing: Set<string>,
  readReviewEvidence?: ReviewEvidenceReader,
  getSnapshot?: () => ProjectSnapshot,
) {
  const readMemoryProposals = createMemoryProposalReader(root);
  for (const action of ["approve", "reopen"] as const) {
    app.post(`/api/work-items/:slug/gates/:stage/${action}`, async (context) => {
      const origin = context.req.header("origin");
      if (origin && origin !== new URL(context.req.url).origin)
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
          403,
        );
      if (
        context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return context.json(coreTextWire({ reason: coreText({ code: "server.jsonGate" }) }), 400);
      let body: unknown;
      try {
        body = await context.req.json();
        if (!body || typeof body !== "object" || Array.isArray(body))
          return context.json(coreTextWire({ reason: coreText({ code: "server.jsonGate" }) }), 400);
      } catch {
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.invalidJson" }) }),
          400,
        );
      }
      const slug = context.req.param("slug");
      const project = readProjectFiles();
      const discoveryFailure = project.warnings.find(({ path }) => path === ".git");
      if (discoveryFailure)
        return context.json(coreTextWire({ reason: discoveryFailure.message }), 503);
      const indexed = indexStints(project.files);
      const snapshot = resolveProjectSnapshot(project, getSnapshot, indexed);
      if (snapshot.setup.tracker === "github-issues" && /^github-[1-9]\d*$/.test(slug))
        return context.json(
          {
            reason: "Use the GitHub gate routes at /api/github/items/:number/gates/:action.",
            reasonCode: "github-gate-route",
          },
          409,
        );
      const item = snapshot.workItems.find((item) => item.slug === slug);
      if (!item)
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.workItemNotFound" }) }),
          404,
        );
      const pending = outstandingMerge(item.stints, slug);
      if (action === "reopen" && pending)
        return context.json(
          coreTextWire({ reason: coreText({ code: "gate.ticketMergePending" }) }),
          409,
        );
      if (action === "approve" && (pending || conflictState(project.worktreePaths.get(slug))))
        return context.json(
          coreTextWire({
            reason: coreText({ code: pending ? "gate.ticketEvidence" : "ship.mergeInProgress" }),
          }),
          409,
        );
      if (item.merged)
        return context.json(coreTextWire({ reason: coreText({ code: "workItem.shipped" }) }), 409);
      const stages = snapshot.workflows[item.workflow].stages;
      const position = stages.findIndex(({ id }) => id === context.req.param("stage"));
      const stage = stages[position];
      if (!stage || !item.stage)
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.stageNotFound" }) }),
          400,
        );
      if (
        snapshot.warnings.some(
          ({ path, message }) =>
            path === `.scratch/${slug}/workflow.yaml` &&
            message.startsWith("Invalid workflow.yaml:"),
        )
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "gate.validWorkflowRequired" }) }),
          409,
        );
      if (item.activeStint || isStintActive(slug) || writing.has(slug))
        return context.json(coreTextWire({ reason: coreText({ code: "gate.activeWrite" }) }), 409);
      if (action === "approve" && stage.gate === "evidence")
        readReviewEvidence?.(project, snapshot);
      else if (action === "approve" && stage.column === "clarify")
        readMemoryProposals(project.files, snapshot);
      const verifiedHead =
        action === "approve"
          ? readImplementGate(
              item,
              snapshot.workflows,
              project.worktreePaths.get(slug),
              indexed.stints,
            )
          : undefined;
      const gate = gateReadiness(item, snapshot.workflows);
      const exception =
        action === "approve" && stage.gate === "evidence" && "failedChecksReason" in body
          ? failedChecksApproval(item, gate, body.failedChecksReason)
          : undefined;
      if (exception && "code" in exception)
        return context.json({ code: exception.code, conditions: gate.conditions }, 409);
      if (action === "approve" && (item.stage !== stage.id || (!gate.ready && !exception))) {
        refresh();
        return context.json(
          coreTextWire({
            reason:
              item.stage !== stage.id ? coreText({ code: "gate.notCurrentStage" }) : gate.reason,
            conditions: gate.conditions,
          }),
          409,
        );
      }
      const closing = action === "approve" ? gateClosingSet(item, snapshot.workflows) : undefined;
      const unresolved =
        closing?.unresolvedItems.map((entry) => entry.unresolved).join("\n") || undefined;
      if (closing && verifiedHead) {
        const ids = new Set(closing.stints.map((entry) => entry.id));
        readMemoryProposals(
          project.files,
          snapshot,
          indexed.stints.filter((stint) => ids.has(stint.id)),
        );
        if (item.memoryProposalError || item.memoryProposals?.length)
          return context.json(
            coreTextWire({ reason: coreText({ code: "gate.decideMemory" }) }),
            409,
          );
        const confirmed = "confirmedUnresolvedItems" in body && body.confirmedUnresolvedItems;
        if (unresolved && !confirmsUnresolvedItems(closing.unresolvedItems, confirmed))
          return context.json(
            {
              reasonCode: "unresolved-confirmation-required",
              unresolvedItems: closing.unresolvedItems,
            },
            409,
          );
      }
      if (
        unresolved &&
        !(
          body &&
          typeof body === "object" &&
          "confirmUnresolved" in body &&
          body.confirmUnresolved === true
        )
      )
        return context.json(
          { reason: unresolved, reasonCode: "unresolved-confirmation-required", unresolved },
          409,
        );
      if (
        action === "reopen" &&
        (position >= stages.findIndex(({ id }) => id === item.stage) ||
          !item.stages[stage.id]?.approved ||
          approvalReopenState(item.stages, stages, stage.id) !== "current")
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "gate.reopenEarlier" }) }),
          409,
        );
      writing.add(slug);
      try {
        const worktree = project.worktreePaths.get(slug);
        const directory = worktree ?? root;
        const commit = (
          await execute("git", ["rev-parse", "HEAD"], {
            cwd: directory,
            encoding: "utf8",
          })
        ).stdout.trim();
        if ((exception && item.headCommit !== commit) || (verifiedHead && verifiedHead !== commit))
          return context.json({ code: "evidence-stale", conditions: gate.conditions }, 409);
        let by = "Developer";
        try {
          by = (
            await execute("git", ["config", "--get", "user.name"], {
              cwd: directory,
              encoding: "utf8",
            })
          ).stdout.trim();
        } catch (error) {
          if ((error as { code?: number }).code !== 1) throw error;
        }
        const record: GateRecord = {
          by: by || "Developer",
          at: new Date().toISOString(),
          commit,
          ...(unresolved ? { unresolvedConfirmed: true } : {}),
          ...(exception && "checks" in exception ? { failedChecks: exception } : {}),
        };
        const updateWorkflow = (text: string | undefined) => {
          if (
            (exception || verifiedHead) &&
            execFileSync("git", ["rev-parse", "HEAD"], {
              cwd: directory,
              encoding: "utf8",
            }).trim() !== commit
          )
            throw new Error("evidence-stale");
          return workflowGate(text, item, stage.id, action, record, snapshot.workflows);
        };
        const followUps =
          action === "approve" && stage.gate === "evidence" ? remainingReview(item).followUps : [];
        if (followUps.length && !worktree)
          return context.json({ code: "review-worktree-required" }, 409);
        const workflowPath = join(directory, ".scratch", slug, "workflow.yaml");
        const reviewPath = join(directory, ".scratch", slug, "review.yaml");
        const message = `${action === "approve" ? "Approve" : "Reopen"} ${stage.id} gate for ${slug}${
          exception && "checks" in exception
            ? `\n\nFailed checks: ${JSON.stringify(exception.checks)}\nReason: ${JSON.stringify(exception.reason)}`
            : ""
        }`;
        const workflowCommit =
          followUps.length && worktree
            ? await withRepoLock(directory, async () => {
                await assertWorkflowUnchanged(directory, `.scratch/${slug}/workflow.yaml`);
                let reviewText = existsSync(reviewPath)
                  ? readFileSync(reviewPath, "utf8")
                  : undefined;
                const current = parseReviewDecisions(reviewText);
                for (const finding of followUps) {
                  if (
                    current.some(
                      (entry) =>
                        entry.kind === "finding" &&
                        entry.id === finding.id &&
                        entry.status !== "open",
                    )
                  )
                    throw new Error("evidence-stale");
                  reviewText = recordReviewDecision(reviewText, {
                    id: finding.id,
                    kind: "finding",
                    status: "follow-up",
                    reason: "",
                    by: "Stintwork",
                    at: record.at,
                  });
                }
                return commitWorkItemReview(
                  directory,
                  slug,
                  reviewText ?? "decisions: []\n",
                  message,
                  undefined,
                  updateWorkflow(
                    existsSync(workflowPath) ? readFileSync(workflowPath, "utf8") : undefined,
                  ),
                );
              })
            : await saveWorkItemWorkflow(directory, slug, updateWorkflow, message);
        const headChanged =
          action === "approve" &&
          workflowCommit !== null &&
          (
            await execute("git", ["rev-parse", `${workflowCommit}^`], {
              cwd: directory,
              encoding: "utf8",
            })
          ).stdout.trim() !== record.commit;
        refresh();
        return context.json(
          coreTextWire({
            ...(headChanged ? { approval: "stale", reason: "head-changed" } : {}),
            stage: action === "approve" ? gate.nextStage : stage.id,
            record,
            commit: workflowCommit,
          }),
        );
      } catch (error) {
        refresh();
        return context.json(coreTextWire({ reason: errorText(error) }), 503);
      } finally {
        writing.delete(slug);
      }
    });
  }
}
