// SPDX-License-Identifier: Apache-2.0

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  type AgentRegistry,
  findingsFormat,
  reReviewFindingsFormat,
  refreshAgentAvailability,
} from "@stintwork/agents";
import {
  approvalReopenState,
  briefAvailability,
  languageInstruction,
  stageCloseInstruction,
  compileBrief,
  coreText,
  coreTextWire,
  createMemoryRepoFiles,
  type DeveloperNote,
  errorText,
  formatBlockers,
  indexProject,
  indexStints,
  loadWorkflows,
  type PermissionLevel,
  type ProjectSnapshot,
  parseReviewDeveloperNotes,
  pendingDeveloperNotes,
  stageHistory,
  pausedTickets,
  permissionPolicy,
  projectPermissionLevel,
  readWorkflow,
  reviewStanding,
  reReviewBriefSection,
  stageAgent,
  ticketAttempts,
  isTicketWorktree,
} from "@stintwork/core";
import { readStint } from "./stint-history.js";
import { verifyRetrySource } from "./ticket-merge.js";
import { trackerUnavailable } from "./sequence-status.js";
import { changedSince, ticketWorktree, workItemDiff, worktreePath } from "@stintwork/git";
import type { Hono } from "hono";
import { classifyGithubError, type GithubDiscovery, GithubReadError } from "./github-discovery.js";
import { githubGateIgnoresBody, githubGateIncludesTickets } from "./github-evidence-scope.js";
import { requireCurrentGithubApproval } from "./github-gates.js";
import {
  githubSnapshotFiles,
  projectGithubGates,
  resolveGithubWorkflow,
} from "./github-snapshot.js";
import {
  type createDetailPublisher,
  dependencyOnlyIncomplete,
  githubRateLimitCoolingDown,
  readGithubTickets,
} from "./github-tickets.js";

export type GithubBriefSource = {
  getGithub: () => GithubDiscovery | undefined;
  beginDetail: ReturnType<typeof createDetailPublisher>;
  readDetail?: typeof readGithubTickets;
  getSnapshot: () => ProjectSnapshot;
  discoveryFailed: () => boolean;
  verifyIdentity: (github: GithubDiscovery, fresh?: boolean) => Promise<boolean>;
  detailFailed: (github: GithubDiscovery, number: number, error: unknown) => void;
  registerDetailIdentities: (
    github: GithubDiscovery,
    detail: Awaited<ReturnType<typeof readGithubTickets>>,
  ) => void;
  refresh: () => void;
  detailSucceeded?: (github: GithubDiscovery, number: number) => void;
};

import { chosenModelAgent, chosenModelChoice } from "./next-start-settings.js";
import { readProjectLanguage } from "./project-language.js";
import type { ProjectFilesReader } from "./work-item-files.js";

export function addBriefPreviewRoute(
  app: Hono,
  readProjectFiles: ProjectFilesReader,
  root: string,
  registry: AgentRegistry,
  refresh: () => void = () => {},
  githubSource?: GithubBriefSource,
) {
  app.get("/api/work-items/:slug/brief-preview", async (context) => {
    context.header("Cache-Control", "no-store");
    const result = await prepareStintBrief(
      readProjectFiles,
      context.req.param("slug"),
      null,
      root,
      registry,
      undefined,
      undefined,
      githubSource,
    );
    refresh();
    if ("reason" in result)
      return context.json(coreTextWire({ reason: result.reason }), result.status);
    const choice = chosenModelChoice(
      indexStints(readProjectFiles().files).stints.filter(
        (stint) => stint.workItem === context.req.param("slug"),
      ),
    );
    return context.json(
      coreTextWire({ ...result.brief, ...(choice ? { modelChoice: choice } : {}) }),
    );
  });
  app.get("/api/work-items/:slug/tickets/:ticket/brief-preview", async (context) => {
    context.header("Cache-Control", "no-store");
    const number = context.req.param("ticket");
    const result = await prepareStintBrief(
      readProjectFiles,
      context.req.param("slug"),
      /^\d+$/.test(number) ? Number(number) : NaN,
      root,
      registry,
      undefined,
      undefined,
      githubSource,
    );
    refresh();
    if ("reason" in result)
      return context.json(coreTextWire({ reason: result.reason }), result.status);
    const choice = chosenModelChoice(
      indexStints(readProjectFiles().files).stints.filter(
        (stint) => stint.workItem === context.req.param("slug"),
      ),
    );
    return context.json(
      coreTextWire({ ...result.brief, ...(choice ? { modelChoice: choice } : {}) }),
    );
  });
}

export async function prepareStintBrief(
  readProjectFiles: ProjectFilesReader,
  slug: string,
  number: number | null,
  root: string,
  registry: AgentRegistry,
  chosenAgent?: string,
  chosenLevel?: PermissionLevel,
  githubSource?: GithubBriefSource,
  fix?:
    | {
        noteId: string;
        mergeConflicts?: { mainBranch: string; mainCommit: string; paths: string[] };
      }
    | { reviewStintId: string; findingIds: string[] },
  stintId?: string,
  resolutionSource?: string,
  reReview?: { fixStintId: string },
) {
  const project = readProjectFiles();
  const files = project.files;
  let snapshot = indexProject(files, { name: "" });
  const github = githubSource?.getGithub();
  const remote = github?.items.find((item) => slug === `github-${item.number}`);
  if (/^github-\d+$/.test(slug) && githubSource?.getSnapshot().github?.errorCode === "identity")
    return { reason: coreText({ code: "gate.identityAmbiguous" }), status: 409 as const };
  let ownDetail:
    | (Awaited<ReturnType<typeof readGithubTickets>> & { fetchedAt: string })
    | undefined;
  if (remote && github && githubSource) {
    if (
      !github.repositoryId ||
      github.errorCode === "identity" ||
      githubSource.getSnapshot().github?.errorCode === "identity"
    )
      return { reason: coreText({ code: "gate.identityAmbiguous" }), status: 409 as const };
    if (githubSource.discoveryFailed())
      return { reason: coreText({ code: "gate.detailUnavailable" }), status: 409 as const };
    if (githubRateLimitCoolingDown(github))
      return { reason: coreText({ code: "gate.detailUnavailable" }), status: 409 as const };
    remote.discoveryComplete ??= remote.complete;
    const publish = githubSource.beginDetail(remote.number);
    try {
      const detail = await (githubSource.readDetail ?? readGithubTickets)(
        root,
        github.repository,
        remote.id,
        remote.number,
      );
      if (!detail.complete && !dependencyOnlyIncomplete(detail))
        throw new GithubReadError("incomplete");
      githubSource.registerDetailIdentities(github, detail);
      ownDetail = { ...detail, fetchedAt: new Date().toISOString() };
      const published = publish(() => {
        remote.detail = ownDetail;
        remote.complete = (remote.discoveryComplete ?? remote.complete) && detail.complete;
        githubSource.detailSucceeded?.(github, remote.number);
      });
      if (!published)
        return { reason: coreText({ code: "gate.detailUnavailable" }), status: 409 as const };
    } catch (error) {
      publish(() => githubSource.detailFailed(github, remote.number, error));
      return {
        reason: coreText({
          code:
            classifyGithubError(error).code === "identity"
              ? "gate.identityAmbiguous"
              : "gate.detailUnavailable",
        }),
        status: 409 as const,
      };
    }
    if (!(remote.discoveryComplete ?? remote.complete))
      return { reason: coreText({ code: "gate.detailUnavailable" }), status: 409 as const };
    let valid = false;
    try {
      valid = await githubSource.verifyIdentity(github);
    } catch {
      /* Refuse unverified identity. */
    }
    githubSource.refresh();
    snapshot = githubSource.getSnapshot();
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    const relative = `.stintwork/github/${github.repository.toLowerCase()}/${remote.number}/workflow.yaml`;
    const record = resolveGithubWorkflow(project, relative, project.worktreePaths.get(slug));
    if (
      !valid ||
      snapshot.github?.errorCode === "identity" ||
      (record !== undefined && !item?.github?.bound)
    )
      return { reason: coreText({ code: "gate.identityAmbiguous" }), status: 409 as const };
    if (
      record !== undefined &&
      !readWorkflow(createMemoryRepoFiles({ [relative]: record }), relative, [], {
        ...loadWorkflows(files),
        workflows: snapshot.workflows,
      })
    )
      return { reason: coreText({ code: "gate.validWorkflowRequired" }), status: 409 as const };
    const ownGithub = {
      ...github,
      items: github.items.map((item) =>
        item.number === remote.number
          ? { ...item, detail: ownDetail, complete: item.discoveryComplete ?? item.complete }
          : item,
      ),
    };
    const ownItem = indexProject(githubSnapshotFiles(project, ownGithub), {
      name: "",
      github: ownGithub,
    }).workItems.find((item) => item.slug === slug);
    snapshot = {
      ...snapshot,
      github: ownGithub,
      workItems: snapshot.workItems.map((item) =>
        item.slug === slug && ownItem
          ? { ...item, tickets: ownItem.tickets, spec: ownItem.spec }
          : item,
      ),
    };
  }
  const workItem = snapshot.workItems.find((item) => item.slug === slug);
  if (!workItem)
    return { reason: coreText({ code: "server.workItemNotFound" }), status: 404 as const };
  const ticket =
    number === null ? null : workItem.tickets.find((candidate) => candidate.number === number);

  const stage = snapshot.workflows[workItem.workflow]?.stages.find(
    (candidate) => candidate.id === workItem.stage,
  );
  if (resolutionSource) {
    const source = workItem.stints.find((s) => s.id === resolutionSource);
    const merge = source?.ticketMerge;
    const path = project.worktreePaths.get(slug);
    if (
      !path ||
      !stage ||
      stage.column !== "implement" ||
      remote ||
      workItem.github ||
      workItem.merged ||
      !number ||
      source?.ticket !== number ||
      !source.worktree ||
      source.stage !== stage.id ||
      merge?.state !== "blocked" ||
      !merge.before ||
      merge.conflict?.resolution?.state !== "running" ||
      merge.conflict.resolution.id !== stintId ||
      !chosenAgent ||
      !chosenLevel
    )
      return { reason: coreText({ code: "brief.retryChanged" }), status: 409 as const };
    const language = readProjectLanguage(root) ?? "en";
    const registered = registry.get(chosenAgent);
    return {
      stage,
      workItem,
      ticket: null,
      workflows: snapshot.workflows,
      brief: {
        language,
        questions: true,
        permissionLevel: chosenLevel,
        agent: chosenAgent,
        warnings: registered ? permissionPolicy(registered, chosenLevel).warnings : [],
        skill: null,
        pointers: [],
        lastHandoff: null,
        changedPaths: merge.paths,
        prompt: [
          `Resolve only the open merge for ticket ${String(number).padStart(2, "0")} in ${path}.`,
          `Work item: ${merge.conflict.target} at ${merge.before}`,
          `Ticket: ${source.worktree.branch} at ${merge.conflict.tip}`,
          "Conflicted paths:",
          ...merge.paths.map((p) => `- ${JSON.stringify(p)}`),
          "Preserve both sides’ intent and any partial resolution. Edit only the conflicted paths. Remove conflict markers and run focused checks. Do not commit, abort, restart, stash or push. Stintwork will checkpoint the merge.",
          "Ask the developer with your structured question tool when unsure. Report any remaining decisions under Unresolved in the handoff.",
          stageCloseInstruction,
          languageInstruction(language),
        ].join("\n"),
      },
    };
  }
  if (ticket === undefined)
    return { reason: coreText({ code: "server.ticketNotFound" }), status: 404 as const };
  const implementation =
    stage?.column === "implement" ||
    (workItem.workflow === undefined &&
      workItem.stage !== undefined &&
      ["implement", "fix", "do"].includes(workItem.stage));
  if (!remote && implementation && ticket && trackerUnavailable(workItem, snapshot, false))
    return { reason: coreText({ code: "brief.trackerUnavailable" }), status: 409 as const };
  if (remote && ticket?.blocked)
    return {
      reason: ownDetail?.warnings.some(
        (warning) => warning === `Issue #${ticket.number}: text blockers unknown.`,
      )
        ? { text: ownDetail.warnings.join(" ") }
        : coreText({
            code: "brief.blockedBy",
            params: { tickets: formatBlockers(ticket.blockedBy, true) },
          }),
      status: 409 as const,
    };
  if (remote && ticket && implementation && ["cancelled", "unknown"].includes(ticket.status))
    return {
      reason: coreText({
        code: ticket.status === "cancelled" ? "brief.ticketCancelled" : "brief.ticketUnknown",
      }),
      status: 409 as const,
    };
  const unavailable = briefAvailability(workItem, ticket, snapshot.workflows);
  if (unavailable)
    return {
      reason: unavailable,
      status: 409 as const,
    };
  if (remote && github && githubSource) {
    projectGithubGates(snapshot, root, project);
    const stages = snapshot.workflows[workItem.workflow].stages;
    const position = stages.findIndex((stage) => stage.id === workItem.stage);
    const labels = new Map(
      ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"].map(
        (role) => [role, role],
      ),
    );
    for (const line of (files.read("docs/agents/triage-labels.md") ?? "").split(/\r?\n/)) {
      const match = /^\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`/.exec(line);
      if (match && labels.has(match[1])) labels.set(match[1], match[2]);
    }
    for (const prior of stages
      .slice(0, position)
      .filter((stage) => stage.gate === "spec" || stage.gate === "tickets")) {
      const approval = await requireCurrentGithubApproval(
        project.worktreePaths.get(slug) ?? root,
        github.repository,
        remote.id,
        remote.number,
        githubGateIncludesTickets(stages, prior.id),
        [...labels.values()],
        workItem.stages[prior.id],
        (error) => githubSource.detailFailed(github, remote.number, error),
        githubGateIgnoresBody(stages, prior.id),
        ownDetail ? Promise.resolve(ownDetail) : undefined,
      );
      if (!approval.ok)
        return {
          reason: coreText({
            code:
              approval.code === "detail-unavailable"
                ? "gate.detailUnavailable"
                : "gate.evidenceChanged",
          }),
          status: 409 as const,
        };
      const projected = workItem.stages[prior.id]?.approved;
      if (
        !projected ||
        approvalReopenState(workItem.stages, stages, prior.id) !== "current" ||
        typeof projected !== "object" ||
        !("remoteState" in projected) ||
        projected.remoteState !== "current"
      )
        return { reason: coreText({ code: "gate.evidenceChanged" }), status: 409 as const };
    }
  }
  if (
    workItem.activeStint &&
    (remote ||
      !ticket ||
      stage?.column !== "implement" ||
      workItem.stints.some(
        (stint) =>
          stint.status === "running" &&
          (stint.stage !== stage.id ||
            stint.ticket === ticket.number ||
            !stint.ticket ||
            !isTicketWorktree(stint.worktree)),
      ))
  )
    return {
      reason: coreText({ code: "stint.alreadyActive" }),
      status: 409 as const,
    };
  if (!stage) return { reason: coreText({ code: "server.stageNotFound" }), status: 409 as const };
  const agent =
    chosenAgent ??
    chosenModelAgent(
      indexStints(project.files).stints.filter((stint) => stint.workItem === slug),
    ) ??
    stageAgent(workItem, stage.id, [...registry.values()], snapshot.workflows);
  const registered = registry.get(agent);
  if (registered) await refreshAgentAvailability(registered);
  let permissionLevel: PermissionLevel;
  try {
    permissionLevel = chosenLevel ?? projectPermissionLevel(files.read(".stintwork/config"));
  } catch (error) {
    return { reason: errorText(error, true), status: 409 as const };
  }
  // An unrelated Implement stint is never the source for a new local ticket.
  const ended = workItem.stints.filter(
    (stint) => stint.status !== "running" && stint.status !== "preparation-failed",
  );
  const localTicket = !remote && stage.column === "implement" ? ticket : undefined;
  const itemPath = project.worktreePaths.get(slug);
  const target =
    localTicket && stintId && itemPath
      ? ticketWorktree(itemPath, slug, localTicket.number, stintId)
      : undefined;
  const visit = stageHistory(workItem, snapshot.workflows);
  const paused = localTicket ? pausedTickets(visit, stage.id).get(localTicket.number) : undefined;
  // An unsuccessful launch must not displace the last attempt that did work.
  const retry =
    visit.find(
      (stint) =>
        !stint.cause?.ticketResolution &&
        stint.ticket === number &&
        stint.status !== "running" &&
        stint.status !== "preparation-failed",
    ) ?? paused;
  const retrySource = visit.find((stint) => {
    if (
      stint.cause?.ticketResolution ||
      stint.ticket !== number ||
      stint.status === "running" ||
      stint.status === "preparation-failed" ||
      stint.ticketMerge ||
      !isTicketWorktree(stint.worktree)
    )
      return false;
    if (!stint.retryConflict || stint.checkpointCommit) return true;
    try {
      const full = readStint(files, stint.id);
      return !!full && !!verifyRetrySource(root, full);
    } catch {
      return false;
    }
  });
  const progress =
    paused && retry && !retry.handoff
      ? readStint(files, retry.id)
          ?.events.slice()
          .reverse()
          .find(
            (event) => event.type === "message" && !event.id.startsWith("setup-") && !event.message,
          )
      : undefined;
  const ticketsStage = [...snapshot.workflows[workItem.workflow].stages]
    .reverse()
    .find((entry) => entry.column === "tickets");
  const attempts = localTicket ? ticketAttempts(visit, stage.id) : undefined;
  const blockers = (localTicket?.blockedBy ?? []).map((number) => {
    const attempt = attempts?.get(number);
    return { number, stint: attempt?.ticketMerge?.state === "verified" ? attempt : undefined };
  });
  // Keep one comparison point for changed paths and history. Each other
  // direct blocker still contributes its own evidence to the prompt.
  const previous = localTicket
    ? (retry ??
      (blockers.length
        ? ended.find((stint) => blockers.some((blocker) => blocker.stint === stint))
        : ended.find((stint) => stint.stage === ticketsStage?.id)))
    : number === null
      ? ended[0]
      : (ended.find((stint) => stint.ticket === number) ?? ended[0]);
  const checkpointCommit = previous?.checkpointCommit ?? null;
  const fixStint = reReview && workItem.stints.find((entry) => entry.id === reReview.fixStintId);
  const fixIndex = fixStint ? workItem.stints.indexOf(fixStint) : -1;
  const priorReport =
    fixIndex >= 0
      ? workItem.stints.slice(fixIndex + 1).find((entry) => entry.findings?.findings)
      : undefined;
  const sentIds = fixStint?.findingIds ?? [];
  let changedPaths: string[] = [];
  let reviewRange: { mergeBase: string; headCommit: string } | undefined;
  try {
    if (stage.gate === "evidence" && project.worktreePaths.has(slug))
      reviewRange = await workItemDiff(root, slug);
    if (checkpointCommit)
      changedPaths = await changedSince(
        project.worktreePaths.get(slug) ?? root,
        checkpointCommit,
        slug,
      );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      reason: coreText({
        code:
          stage.gate === "evidence" ? "server.reviewDiffFailed" : "server.checkpointCompareFailed",
        params: { detail },
      }),
      status: 503 as const,
    };
  }
  let reviewNotes: DeveloperNote[];
  try {
    reviewNotes =
      stage.column === "implement" || fix
        ? parseReviewDeveloperNotes(files.read(`.scratch/${slug}/review.yaml`))
        : [];
  } catch (error) {
    return { reason: errorText(error, true), status: 409 as const };
  }
  const branchRange = reviewRange;
  if (reReview && reviewRange && priorReport?.findings?.commit) {
    reviewRange = await reReviewRange(
      project.worktreePaths.get(slug) ?? root,
      reviewRange,
      priorReport.findings.commit,
    );
  }
  const brief = compileBrief({
    language: readProjectLanguage(root) ?? "en",
    files,
    workItem,
    stage: fix
      ? {
          ...stage,
          ...snapshot.workflows[workItem.workflow].stages.find(
            (entry) => entry.column === "implement",
          ),
          id: stage.id,
          name: stage.name,
        }
      : stage,
    ticket,
    lastHandoff: previous?.handoff,
    retry: paused && {
      id: paused.id,
      status: paused.status,
      reason: paused.error ?? paused.handoffError,
      progress: progress?.type === "message" ? progress.text : undefined,
    },
    ticketWorktree: target,
    directBlockers: blockers.map(({ number, stint }) => ({
      number,
      handoff: stint?.handoff,
      checkpointCommit: stint?.checkpointCommit,
    })),
    ticketHandoffSource:
      localTicket && (retry || !blockers.length)
        ? retry
          ? "Previous ticket"
          : "Tickets"
        : undefined,
    developerNotes: pendingDeveloperNotes(
      indexStints(files).stints.filter((stint) => stint.workItem === slug),
      fix ? reviewNotes.filter((note) => "noteId" in fix && note.id === fix.noteId) : reviewNotes,
    ),
    checkpointCommit,
    changedPaths,
    reviewRange,
    ...(remote && github && ownDetail?.fetchedAt
      ? {
          github: {
            repository: github.repository,
            repositoryId: github.repositoryId,
            parent: { number: remote.number, id: remote.id, url: remote.url },
            ticket: ticket
              ? {
                  number: ticket.number,
                  id: ownDetail.tickets.find((t) => t.number === ticket.number)?.id ?? "",
                  url: ticket.path,
                }
              : null,
            blockers: ticket?.blockedBy ?? [],
            fetchedAt: ownDetail.fetchedAt,
            worktreePath:
              project.worktreePaths.get(slug) ??
              (await worktreePath(root, slug).catch(() => undefined)),
          },
        }
      : {}),
  });
  let reviewPrompt = brief.prompt;
  if (reReview) {
    if (reviewRange)
      reviewPrompt = reviewPrompt
        .replaceAll(
          `${reviewRange.mergeBase}...${reviewRange.headCommit}`,
          `${reviewRange.mergeBase}..${reviewRange.headCommit}`,
        )
        .replace(
          "(merge base to reviewed commit)",
          reviewRange === branchRange
            ? "(whole branch; reviewed commit is unavailable or not an ancestor)"
            : "(reviewed commit to HEAD)",
        );
    const findings = workItem.stints.flatMap((entry) => entry.findings?.findings ?? []);
    const sent = sentIds
      .map((id) => findings.find((finding) => finding.id === id))
      .filter((finding) => finding !== undefined);
    const decisions = (workItem.reviewDecisions ?? []).filter(
      (decision) =>
        decision.kind === "finding" &&
        ["accepted", "resolved", "follow-up"].includes(decision.status),
    );
    const followUps = reviewStanding(
      workItem.stints,
      workItem.reviewDecisions ?? [],
      workItem.stage,
    ).followUps;
    const decided = formatDecidedFindings(findings, decisions, followUps);
    reviewPrompt += reReviewBriefSection(
      branchRange
        ? `${branchRange.mergeBase}..${branchRange.headCommit}`
        : `main..stintwork/${slug}`,
      sent,
      decided,
    );
  }
  let mergeBrief = "";
  if (fix && "noteId" in fix && fix.mergeConflicts) {
    const worktree = project.worktreePaths.get(slug);
    if (!worktree)
      return { reason: coreText({ code: "server.worktreeUnavailable" }), status: 409 as const };
    const git = async (args: string[]) =>
      (
        await promisify(execFile)("git", args, { cwd: worktree, maxBuffer: 16 * 1024 * 1024 })
      ).stdout.trim();
    try {
      const base = await git(["merge-base", "HEAD", fix.mergeConflicts.mainCommit]);
      const list = async (end: string) => {
        const range = `${base}..${end}`;
        const [log, count] = await Promise.all([
          git(["log", "-n", "60", "--format=%h %s", range]),
          git(["rev-list", "--count", range]),
        ]);
        return `${log || "(none)"}\n${Math.max(0, Number(count) - 60)} commits omitted.`;
      };
      const [ours, theirs] = await Promise.all([list("HEAD"), list(fix.mergeConflicts.mainCommit)]);
      mergeBrief = `\n\n## Resolve merge conflicts\nMerge ${fix.mergeConflicts.mainBranch} at ${fix.mergeConflicts.mainCommit}.\nConflicted files:\n${fix.mergeConflicts.paths.map((path) => `- ${path}`).join("\n")}\n\nWork item commits since merge base:\n${ours || "(none)"}\n\nMain commits since merge base:\n${theirs || "(none)"}\n\nKeep the intent of both sides. Read each side's tickets, ADRs or commit messages when unsure. Leave no conflict markers. Do not commit, abort, restart or stash the merge. Run focused checks. Put anything you cannot decide under Unresolved in the handoff.`;
    } catch (error) {
      return { reason: errorText(error, true), status: 409 as const };
    }
  }
  const policy = registered ? permissionPolicy(registered, permissionLevel) : undefined;
  return {
    workItem,
    ticket,
    stage,
    workflows: snapshot.workflows,
    ticketWorktree: target,
    retrySource: paused && retrySource ? retrySource.id : undefined,
    brief: {
      ...brief,
      ...(mergeBrief ? { prompt: `${brief.prompt}${mergeBrief}` } : {}),
      agent,
      permissionLevel,
      warnings: policy?.warnings ?? [],
      ...(stage.gate === "evidence" && !fix
        ? {
            prompt: `${reviewPrompt}${previous?.cause?.mergeConflicts ? `\n\nThis range contains a merge of ${previous.cause.mergeConflicts.mainBranch} at ${previous.cause.mergeConflicts.mainCommit}. Judge the resolution and the work item's own changes, not everything main changed.${reReview ? " Review the resolution and how the merged code works together with the work item’s changes too." : ""}` : ""}\n\nAfter-turn findings format for ${stage.skill}:\n${reReview ? reReviewFindingsFormat(sentIds) : findingsFormat}`,
          }
        : {}),
      ...(fix && "reviewStintId" in fix
        ? {
            prompt: `${brief.prompt}\n\n## Review findings\nFrom review — address these findings in ${snapshot.workflows[workItem.workflow].stages.find((entry) => entry.column === "implement")?.name ?? "implementation"}:\n\n${workItem.stints
              .flatMap((stint) => stint.findings?.findings ?? [])
              .filter((finding) => fix.findingIds.includes(finding.id))
              .map(
                (finding) =>
                  `### ${finding.title}\nFinding ${finding.id} · ${finding.axis} · ${finding.severity}\n${finding.path}:${finding.line}\n${finding.body}${(() => {
                    const note = workItem.stints
                      .find((stint) => stint.id === fix.reviewStintId)
                      ?.findings?.earlier?.find(
                        (entry) => entry.id === finding.id && entry.status === "not-fixed",
                      )?.note;
                    return note ? `\nRe-review: ${note}` : "";
                  })()}`,
              )
              .join("\n\n")}`,
          }
        : {}),
    },
  };
}

export function retryConflictPrompt(tip: string, baseCommit: string, paths: string[]) {
  return `\n\n## Resolve merge conflicts first\nThe previous attempt's checkpoint ${tip} is being merged into this ticket branch at ${baseCommit}.\nConflicted files:\n${paths.map((path) => `- ${path}`).join("\n")}\n\nKeep the intent of both sides. Leave no conflict markers. Do not commit, abort, restart or stash the merge.\n\nThen continue the ticket.`;
}

export async function reReviewRange(
  cwd: string,
  branch: { mergeBase: string; headCommit: string },
  reviewed: string,
) {
  try {
    await promisify(execFile)("git", ["merge-base", "--is-ancestor", reviewed, branch.headCommit], {
      cwd,
    });
    return { ...branch, mergeBase: reviewed };
  } catch {
    return branch;
  }
}

export function formatDecidedFindings(
  findings: { id: string; title: string }[],
  decisions: { id: string; reason: string }[],
  followUps: { title: string }[],
) {
  return [
    ...decisions.map(
      (decision) =>
        `- ${findings.find((finding) => finding.id === decision.id)?.title ?? decision.id}: ${decision.reason}`,
    ),
    ...followUps.map((finding) => `- ${finding.title}: Follow-up after re-review`),
  ];
}
