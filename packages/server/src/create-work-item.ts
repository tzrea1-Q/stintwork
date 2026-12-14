// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import {
  coreText,
  coreTextWire,
  deriveWorkItemSlug,
  detectSetup,
  errorText,
  indexProject,
  prepareWorkItemCreation,
  type WorkflowStage,
  isPermissionLevel,
  type PermissionLevel,
} from "@stintwork/core";
import {
  checkWorkItemCreation,
  commitWorkItemCreation,
  WorkItemCreationRefusal,
} from "@stintwork/git";
import type { Hono } from "hono";
import { readStartIntent, type StartIntent } from "./next-start.js";
import { createNodeRepoFiles } from "./repo-files.js";
import type { ProjectFilesReader } from "./work-item-files.js";

export class InvalidCreationStart extends Error {}

export function addWorkItemCreationRoutes(
  app: Hono,
  root: string,
  readProjectFiles: ProjectFilesReader,
  refresh: () => void,
  startCreation: (details: {
    slug: string;
    stage: WorkflowStage;
    agent: string;
    startId: string;
    model?: string;
    reasoning_effort?: string;
    speed?: string;
    permissionLevel?: PermissionLevel;
  }) => ((commit?: string) => StartIntent | null) | null,
  agentForModel: (model: string) => string | undefined,
) {
  const pending = new Map<string, Promise<void>>();
  for (const preview of [true, false]) {
    app.post(preview ? "/api/work-items/preview" : "/api/work-items", async (context) => {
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
          coreTextWire({ reason: coreText({ code: "server.jsonWorkItem" }) }),
          400,
        );
      let input: unknown;
      try {
        input = await context.req.json();
      } catch {
        return context.json(
          coreTextWire({ reason: coreText({ code: "server.invalidJson" }) }),
          400,
        );
      }
      let validated = false;
      let releasePending: (() => void) | undefined;
      let finishStart: ((commit?: string) => StartIntent | null) | null = null;
      try {
        // startId is a client-generated stable identifier reused for the same submission.
        const request =
          input && typeof input === "object" && !Array.isArray(input)
            ? (input as Record<string, unknown>)
            : {};
        const start = request.start;
        if (
          start !== undefined &&
          (!start ||
            typeof start !== "object" ||
            Array.isArray(start) ||
            (!("agent" in start) && !("model" in start)) ||
            ("agent" in start &&
              (typeof (start as Record<string, unknown>).agent !== "string" ||
                !(start as Record<string, string>).agent.trim())) ||
            typeof (start as Record<string, unknown>).startId !== "string" ||
            !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test((start as Record<string, string>).startId) ||
            ("permissionLevel" in start &&
              !isPermissionLevel((start as Record<string, unknown>).permissionLevel)) ||
            (["model", "reasoning_effort", "speed"] as const).some(
              (key) =>
                key in start &&
                (typeof (start as Record<string, unknown>)[key] !== "string" ||
                  !(start as Record<string, string>)[key].trim() ||
                  (start as Record<string, string>)[key].length > 200),
            ))
        )
          return context.json({ reason: "Invalid start request" }, 400);
        const requested = start as
          | {
              agent?: string;
              startId: string;
              model?: string;
              reasoning_effort?: string;
              speed?: string;
              permissionLevel?: PermissionLevel;
            }
          | undefined;
        const resolvedAgent =
          requested?.agent ?? (requested?.model ? agentForModel(requested.model) : undefined);
        if (requested && !resolvedAgent)
          return context.json({ reason: "Unknown or ambiguous model" }, 400);
        const choice =
          requested && resolvedAgent ? { ...requested, agent: resolvedAgent } : undefined;
        if (!preview && choice) {
          const slug = deriveWorkItemSlug(request.title, request.slug);
          const inFlight = pending.get(slug);
          if (inFlight) await inFlight;
          const candidates =
            "slug" in request
              ? [slug]
              : [
                  slug,
                  ...indexProject(readProjectFiles().files, { name: "" })
                    .workItems.map((item) => item.slug)
                    .filter((candidate) => {
                      const match = /-(\d+)$/.exec(candidate);
                      if (!match || Number(match[1]) < 2) return false;
                      const tail = match[0];
                      return (
                        candidate === `${slug.slice(0, 48 - tail.length).replace(/-$/, "")}${tail}`
                      );
                    }),
                ];
          for (const candidate of candidates) {
            const prior = readStartIntent(root, candidate);
            if (
              prior?.cause.create &&
              prior.startId === choice.startId &&
              prior.agent === choice.agent &&
              (["model", "reasoning_effort", "speed", "permissionLevel"] as const).every((key) =>
                prior.creationChoice
                  ? choice[key] === prior.creationChoice[key]
                  : choice[key] === undefined || choice[key] === prior.settings[key],
              )
            )
              return context.json(
                {
                  slug: candidate,
                  commit: prior.cause.commit,
                  nextStart: { ...prior, stage: prior.targetStage },
                },
                200,
              );
            if (prior?.cause.create && prior.startId === choice.startId)
              throw new WorkItemCreationRefusal({
                code: "creation.exists",
                params: { slug: candidate },
              });
            if (!prior) {
              const snapshot = indexProject(readProjectFiles().files, { name: "" });
              const item = snapshot.workItems.find((entry) => entry.slug === candidate);
              const stage = item && snapshot.workflows[item.workflow]?.stages[0];
              if (item && stage?.skill === null && item.stage === stage.id) {
                const log = execFileSync(
                  "git",
                  [
                    "log",
                    "-1",
                    "--format=%H%n%B",
                    "HEAD",
                    "--",
                    `.scratch/${candidate}/workflow.yaml`,
                  ],
                  { cwd: root, encoding: "utf8" },
                )
                  .trim()
                  .split("\n");
                if (
                  log[1] === `Create work item ${candidate}` &&
                  log.includes(`Stintwork-Create-Start: ${choice.startId}`)
                )
                  return context.json(
                    { slug: candidate, commit: log[0], nextStart: null, firstStageSkill: null },
                    200,
                  );
              }
            }
          }
          let done: () => void = () => {};
          const wait = new Promise<void>((resolve) => {
            done = resolve;
          });
          pending.set(slug, wait);
          releasePending = () => {
            if (pending.get(slug) === wait) pending.delete(slug);
            done();
          };
        }
        const prepare = () => {
          if (detectSetup(createNodeRepoFiles(root)).tracker === "github-issues")
            throw new WorkItemCreationRefusal({ code: "creation.githubTracker" });
          const project = readProjectFiles();
          if (project.warnings.some(({ path }) => path === ".git"))
            throw new WorkItemCreationRefusal({ code: "roadmap.worktreesUnreadable" });
          const snapshot = indexProject(project.files, { name: "" });
          const base = deriveWorkItemSlug(request.title, request.slug);
          let creation: ReturnType<typeof prepareWorkItemCreation>;
          for (let suffix = 1; ; suffix++) {
            const tail = suffix === 1 ? "" : `-${suffix}`;
            const slug = `${base.slice(0, 48 - tail.length).replace(/-$/, "")}${tail}`;
            try {
              checkWorkItemCreation(root, {
                slug,
                ...(request.milestone != null ? { roadmapText: "" } : {}),
              });
              if (
                project.worktreePaths.has(slug) ||
                snapshot.workItems.some((item) => item.slug === slug)
              )
                throw new WorkItemCreationRefusal({ code: "creation.exists", params: { slug } });
              creation = prepareWorkItemCreation(
                { ...request, slug },
                snapshot.workflows,
                createNodeRepoFiles(root).read(".stintwork/roadmap.md") ?? "",
              );
              break;
            } catch (error) {
              if (
                "slug" in request ||
                !(error instanceof WorkItemCreationRefusal) ||
                error.coreText.code !== "creation.exists" ||
                project.worktreePaths.has(slug) ||
                !snapshot.workItems.some((item) => item.slug === slug)
              )
                throw error;
              const path = `.scratch/${slug}`;
              const git = (args: string[]) =>
                execFileSync("git", ["--literal-pathspecs", ...args, "--", path], {
                  cwd: root,
                  encoding: "utf8",
                  stdio: ["ignore", "pipe", "pipe"],
                }).trim();
              if (git(["status", "--porcelain=v1", "--untracked-files=all"]) || !git(["ls-files"]))
                throw error;
            }
          }
          validated = true;
          if (!preview && choice) {
            const stage = snapshot.workflows[request.workflow as string].stages[0];
            finishStart = startCreation({ slug: creation.slug, stage, ...choice });
            return { ...creation, startId: choice.startId };
          }
          return creation;
        };
        if (preview) return context.json(coreTextWire({ slug: prepare().slug }));
        const result = await commitWorkItemCreation(root, prepare);
        refresh();
        if (choice) {
          const finish = finishStart as ((commit?: string) => StartIntent | null) | null;
          finishStart = null;
          const intent = finish?.(result.commit) ?? null;
          return context.json(
            coreTextWire({
              ...result,
              nextStart: intent ? { ...intent, stage: intent.targetStage } : null,
              ...(intent ? {} : { firstStageSkill: null }),
            }),
            201,
          );
        }
        return context.json(coreTextWire(result), 201);
      } catch (error) {
        (finishStart as ((commit?: string) => StartIntent | null) | null)?.();
        return context.json(
          coreTextWire({ reason: errorText(error) }),
          error instanceof WorkItemCreationRefusal
            ? 409
            : error instanceof InvalidCreationStart
              ? 400
              : validated
                ? 503
                : 400,
        );
      } finally {
        releasePending?.();
      }
    });
  }
}
