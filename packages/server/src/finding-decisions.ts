// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ProjectSnapshot } from "@stintwork/core";
import {
  coreText,
  coreTextWire,
  createMemoryRepoFiles,
  errorText,
  reviewStanding,
  type ReviewDecision,
} from "@stintwork/core";
import type { Hono } from "hono";
import { type GithubDiscovery, validateGithubIdentities } from "./github-discovery.js";
import { resolveGithubWorkflow } from "./github-snapshot.js";
import { readStartIntent } from "./next-start.js";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import type { ReviewEvidenceReader } from "./review-evidence.js";
import { saveWorkItemReview } from "./review-writes.js";
import type { ProjectFilesReader } from "./work-item-files.js";

export function reviewDecisionAuthor(worktree: string) {
  try {
    return (
      execFileSync("git", ["config", "--get", "user.name"], {
        cwd: worktree,
        encoding: "utf8",
        stdio: "pipe",
      }).trim() || "Developer"
    );
  } catch (error) {
    if ((error as { status?: number }).status !== 1) throw error;
    return "Developer";
  }
}

export function buildReviewDecision(
  entry: Pick<ReviewDecision, "id" | "kind" | "status" | "reason"> & { blob?: string },
  by: string,
  at: string,
): ReviewDecision {
  return { ...entry, by, at };
}

export function addFindingDecisionRoutes(
  app: Hono,
  root: string,
  readProjectFiles: ProjectFilesReader,
  refresh: () => void,
  isStintActive: (slug: string) => boolean,
  writing: Set<string>,
  isChecking: (slug: string) => boolean,
  readReviewEvidence?: ReviewEvidenceReader,
  getSnapshot?: () => ProjectSnapshot,
  getGithub?: () => GithubDiscovery | undefined,
  prepareFix?: (details: {
    slug: string;
    stage: string;
    implementation: string;
    commit: string;
    noteId: string;
    findingIds: string[];
  }) => (committed: boolean) => void,
) {
  for (const action of ["decision", "send-back", "accept-risky-path"] as const) {
    const route = action === "accept-risky-path" ? "risky-paths/accept" : `findings/${action}`;
    app.post(`/api/work-items/:slug/${route}`, async (context) => {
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
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.jsonFinding" }) }),
          400,
        );
      let body: unknown;
      try {
        body = await context.req.json();
      } catch {
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.invalidJson" }) }),
          400,
        );
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.jsonFinding" }) }),
          400,
        );
      const request = body as Record<string, unknown>;
      const validIds =
        Array.isArray(request.ids) &&
        request.ids.length > 0 &&
        request.ids.every((id) => typeof id === "string" && !!id.trim()) &&
        new Set(request.ids).size === request.ids.length;
      if (
        action === "accept-risky-path" &&
        (typeof request.id !== "string" ||
          typeof request.blob !== "string" ||
          !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(request.blob) ||
          typeof request.reason !== "string" ||
          !request.reason.trim())
      )
        return context.json(coreTextWire({ reason: coreText({ code: "review.chooseRisk" }) }), 400);
      if (
        action === "decision" &&
        ((request.ids === undefined
          ? typeof request.id !== "string" || !request.id.trim()
          : request.id !== undefined || !validIds) ||
          typeof request.status !== "string" ||
          !["open", "resolved", "accepted"].includes(request.status) ||
          (request.reason !== undefined && typeof request.reason !== "string") ||
          (request.status === "accepted" &&
            (typeof request.reason !== "string" || !request.reason.trim())))
      )
        return context.json(
          coreTextWire({
            reason: coreText({ code: "review.chooseFinding" }),
          }),
          400,
        );
      if (
        action === "send-back" &&
        request.ids !== undefined &&
        (!Array.isArray(request.ids) ||
          request.ids.length === 0 ||
          request.ids.some((id) => typeof id !== "string" || !id.trim()) ||
          new Set(request.ids).size !== request.ids.length)
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "review.chooseFinding" }) }),
          400,
        );
      const slug = context.req.param("slug");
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
      if (item.merged)
        return context.json(coreTextWire({ reason: coreText({ code: "workItem.shipped" }) }), 409);
      const intent = action === "send-back" ? readStartIntent(root, slug) : undefined;
      if (
        item.activeStint ||
        isStintActive(slug) ||
        writing.has(slug) ||
        isChecking(slug) ||
        // A crash can leave a close-pending send-back without its commit. `writing` covers a
        // live one, so let the developer replace what is left.
        (intent?.cause.reviewNote && ["ready", "starting", "uncertain"].includes(intent.state)) ||
        (intent?.cause.reReview &&
          ["close-pending", "ready", "starting", "uncertain"].includes(intent.state))
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "review.activeWrite" }) }),
          409,
        );
      if (action === "accept-risky-path") {
        readReviewEvidence?.(project, snapshot);
        if (item.reviewEvidenceError || item.riskyPaths === undefined)
          return context.json(
            coreTextWire({
              reason: item.reviewEvidenceError ?? coreText({ code: "review.riskyPathsUnreadable" }),
            }),
            503,
          );
        if (!item.riskyPaths.some((risk) => risk.path === request.id && risk.blob === request.blob))
          return context.json(
            coreTextWire({ reason: coreText({ code: "review.riskyPathChanged" }) }),
            409,
          );
        const worktree = project.worktreePaths.get(slug);
        if (!worktree)
          return context.json(
            coreTextWire({ reason: coreText({ code: "server.worktreeUnavailable" }) }),
            409,
          );
        writing.add(slug);
        try {
          const by = reviewDecisionAuthor(worktree);
          const decision: ReviewDecision = buildReviewDecision(
            {
              id: request.id as string,
              blob: request.blob as string,
              kind: "risky-path",
              status: "accepted",
              reason: (request.reason as string).trim(),
            },
            by,
            new Date().toISOString(),
          );
          const commit = await saveWorkItemReview(worktree, slug, decision);
          refresh();
          return context.json(coreTextWire({ decision, commit }));
        } catch (error) {
          return context.json(coreTextWire({ reason: errorText(error) }), 503);
        } finally {
          writing.delete(slug);
        }
      }
      const reviewPath = `.scratch/${slug}/review.yaml`;
      const workflowPath = item.github
        ? `.stintwork/github/${item.github.repository.toLowerCase()}/${item.github.number}/workflow.yaml`
        : `.scratch/${slug}/workflow.yaml`;
      if (
        snapshot.warnings.some(
          ({ path, code }) =>
            path === reviewPath ||
            (action === "send-back" &&
              path === workflowPath &&
              !(item.github && code === "github-workflow-divergence")),
        )
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "review.validFilesRequired" }) }),
          409,
        );
      const standing = reviewStanding(
        item.stints,
        item.reviewDecisions ?? [],
        snapshot.workflows[item.workflow].stages.find((stage) => stage.gate === "evidence")?.id,
      );
      const findings =
        action === "send-back"
          ? [...standing.open, ...standing.followUps]
          : item.stints.flatMap((stint) => stint.findings?.findings ?? []);
      const selected =
        action === "decision"
          ? findings.filter((finding) =>
              request.ids === undefined
                ? finding.id === request.id
                : (request.ids as string[]).includes(finding.id),
            )
          : findings.filter(
              (finding) =>
                (request.ids === undefined || (request.ids as string[]).includes(finding.id)) &&
                !item.reviewDecisions?.some(
                  (entry) =>
                    entry.kind === "finding" &&
                    entry.id === finding.id &&
                    ["resolved", "accepted", "follow-up"].includes(entry.status),
                ),
            );
      if (
        !selected.length ||
        (Array.isArray(request.ids) && selected.length !== request.ids.length)
      )
        return context.json(
          coreTextWire({
            reason:
              action === "decision"
                ? coreText({ code: "review.findingNotFound" })
                : coreText({ code: "review.noOpenFindings" }),
          }),
          action === "decision" ? 404 : 409,
        );
      const implementation = snapshot.workflows[item.workflow].stages.find(
        (stage) => stage.column === "implement",
      );
      if (action === "send-back" && !implementation)
        return context.json({ code: "no-implementation-stage" }, 409);
      if (action === "send-back" && !prepareFix)
        return context.json({ code: "fix-start-unavailable" }, 409);
      if (
        action === "send-back" &&
        (snapshot.workflows[item.workflow].stages.find(({ id }) => id === item.stage)?.gate !==
          "evidence" ||
          !implementation)
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "review.sendBackStages" }) }),
          409,
        );
      const worktree = project.worktreePaths.get(slug);
      if (!worktree)
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.worktreeUnavailable" }) }),
          409,
        );
      let workflowText: string | undefined;
      if (action === "send-back" && item.github) {
        const github = getGithub?.();
        const remote = github?.items.find(
          (entry) => entry.id === item.github?.issueId && entry.number === item.github.number,
        );
        workflowText = resolveGithubWorkflow(project, workflowPath, worktree);
        if (
          !github ||
          !remote ||
          !item.github.bound ||
          !workflowText ||
          snapshot.github?.errorCode === "identity"
        )
          return context.json(
            coreTextWire({ reason: coreText({ code: "gate.identityAmbiguous" }) }),
            409,
          );
        try {
          validateGithubIdentities(createMemoryRepoFiles({ [workflowPath]: workflowText }), {
            ...github,
            complete: false,
            items: [remote],
          });
        } catch {
          return context.json(
            coreTextWire({ reason: coreText({ code: "gate.identityAmbiguous" }) }),
            409,
          );
        }
      }
      const reason = typeof request.reason === "string" ? request.reason.trim() : "";
      const status =
        action === "send-back" ? "sent-back" : (request.status as ReviewDecision["status"]);
      const previous = item.reviewDecisions?.find(
        (entry) => entry.kind === "finding" && entry.id === request.id,
      );
      if (
        action === "decision" &&
        request.ids === undefined &&
        previous?.status === status &&
        previous.reason === reason
      )
        return context.json(coreTextWire({ decision: previous }));
      writing.add(slug);
      try {
        let by = "Developer";
        try {
          by =
            execFileSync("git", ["config", "--get", "user.name"], {
              cwd: worktree,
              encoding: "utf8",
            }).trim() || by;
        } catch (error) {
          if ((error as { status?: number }).status !== 1) throw error;
        }
        const at = new Date().toISOString();
        const decisions: ReviewDecision[] = selected.map((finding) =>
          buildReviewDecision(
            {
              id: finding.id,
              kind: "finding",
              status,
              reason: action === "send-back" ? "" : reason,
            },
            by,
            at,
          ),
        );
        const record = {
          by,
          at,
          source: "review" as const,
          commit: execFileSync("git", ["rev-parse", "HEAD"], {
            cwd: worktree,
            encoding: "utf8",
          }).trim(),
        };
        const sendBack =
          action === "send-back" && implementation
            ? {
                note: {
                  id: `review:${randomUUID()}`,
                  at,
                  source: "review" as const,
                  text: [
                    "## Review findings",
                    `From review — address these findings in ${implementation.name}:`,
                    ...selected.map(
                      (finding) =>
                        `### ${finding.title}\nFinding ${finding.id} · ${finding.axis} · ${finding.severity}\n${finding.path}:${finding.line}\n${finding.body}`,
                    ),
                    ...(reason ? [`Developer note: ${reason}`] : []),
                  ].join("\n\n"),
                },
              }
            : undefined;
        const dispatch =
          sendBack &&
          implementation &&
          prepareFix?.({
            slug,
            stage: item.stage as string,
            implementation: implementation.id,
            commit: record.commit,
            noteId: sendBack.note.id,
            findingIds: selected.map((finding) => finding.id),
          });
        if (sendBack && !dispatch) throw new Error("Fix start unavailable");
        let commit: string;
        try {
          commit = await saveWorkItemReview(worktree, slug, decisions, undefined, sendBack);
        } catch (error) {
          dispatch?.(false);
          throw error;
        }
        dispatch?.(true);
        refresh();
        return context.json(
          coreTextWire(
            action === "decision"
              ? { decision: decisions[0], decisions, commit }
              : {
                  decisions,
                  stage: item.stage,
                  stageName: snapshot.workflows[item.workflow].stages.find(
                    ({ id }) => id === item.stage,
                  )?.name,
                  record,
                  commit,
                },
          ),
        );
      } catch (error) {
        refresh();
        return context.json(coreTextWire({ reason: errorText(error) }), 409);
      } finally {
        writing.delete(slug);
      }
    });
  }
}
