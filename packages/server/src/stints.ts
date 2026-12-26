// SPDX-License-Identifier: Apache-2.0

import { AsyncLocalStorage } from "node:async_hooks";

import { execFile, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setImmediate as yieldImmediate } from "node:timers/promises";
import { promisify } from "node:util";
import {
  AgentAuthenticationError,
  type AgentLauncher,
  type AgentPreparationEvent,
  type AgentPreparationOptions,
  type AgentRegistry,
  type AgentStint,
  type AgentStintResult,
  adapterHost,
  agentCacheDirectory,
  createAgentRegistry,
  findingsRequest,
  reReviewFindingsRequest,
  handoffRequest,
  isSourceConfirmed,
  type PreparedAgent,
  ProcessOwnershipError,
  type RegisteredAgent,
  readExecutableIdentity,
  readSourceConfirmations,
  recordSourceConfirmation,
  refreshAgentAvailability,
  stopStintProcesses,
  systemProcesses,
} from "@stintwork/agents";
import {
  type AgentPreparationProgress,
  type AgentSelection,
  agentUnavailable,
  approvalReopenState,
  type BriefHandoff,
  type CheckpointWarning,
  type CoreText,
  CoreTextError,
  coreText,
  coreTextFields,
  coreTextWire,
  defaultPermissionLevel,
  eligibleTickets,
  errorText,
  failedChecksForApproval,
  foldStintLog,
  gateReadiness,
  gateStints,
  implementTicketGate,
  hasUnresolvedHandoff,
  indexStints,
  isOwnRecordPath,
  isPermissionLevel,
  isCoreTextMessage,
  isStintLogEntry,
  languageInstruction,
  type PermissionLevel,
  parseReviewDecisions,
  parseReviewDeveloperNotes,
  stageHistory,
  pausedTickets,
  pendingStintPermissions,
  pendingStintQuestions,
  questionsFromSchema,
  type ReviewFindings,
  reconstructReplies,
  remainingReview,
  reviewStanding,
  type Stint,
  type StintLiveMessage,
  type StintLogEntry,
  type StintProcessAttempt,
  type StintProgress,
  type StintRecoveryData,
  selectNextTicket,
  ticketAttempts,
  ticketBaseline,
  ticketsForSelection,
  ticketStintLimit,
  settingOption,
  stageAgent,
  stintConfigOptions,
  stintSettings,
  type Warning,
  type WorkflowStage,
  isTicketWorktree,
} from "@stintwork/core";
import {
  assertBranch,
  createTicketWorktree,
  prepareTicketResolution,
  mergeTicket,
  ticketBase,
  beginConflictMerge,
  commitStintworkSetup,
  committedRiskyPaths,
  createCheckpoint,
  discardConflictMerge,
  ensureWorktree,
  installWorktreeDependencies,
  withRepoLock,
  worktreeGitDirectories,
} from "@stintwork/git";
import { Context, type Hono } from "hono";
import { stream } from "hono/streaming";
import { projectLocalApprovals } from "./approval-head.js";
import { type GithubBriefSource, prepareStintBrief, retryConflictPrompt } from "./brief-preview.js";
import type { createChecks } from "./checks.js";
import {
  type CloseProgress,
  type CloseStepId,
  discardCloseProgress,
  readCloseProgress,
  staleCloseProgress,
  writeCloseProgress,
} from "./close-stage-progress.js";
import {
  confirmsUnresolvedItems,
  gateClosingSet,
  memoryBase,
  memoryGroupConflict,
} from "./close-stage-proposals.js";
import { conflictState } from "./conflict-state.js";
import { InvalidCreationStart } from "./create-work-item.js";
import {
  addFindingDecisionRoutes,
  buildReviewDecision,
  reviewDecisionAuthor,
} from "./finding-decisions.js";
import { addGateRoutes } from "./gates.js";
import { addMarkShippedRoute } from "./mark-shipped.js";
import {
  addMemoryProposalRoutes,
  createMemoryProposalReader,
  decideMemoryProposals,
} from "./memory-proposals.js";
import { createModelCatalog } from "./model-catalog.js";
import { nextStageChoice } from "./next-stage-choice.js";
import {
  hasRestoreHold,
  readStartIntent,
  readWorkItemPermission,
  removeStartIntent,
  type StartIntent,
  transitionStartIntent,
  writeStartIntent,
  writeWorkItemPermission,
} from "./next-start.js";
import { chosenModelAgent, nextStartSettings } from "./next-start-settings.js";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import { questionContent } from "./question-answers.js";
import { createNodeRepoFiles } from "./repo-files.js";
import { sameWork, type ReviewEvidenceReader } from "./review-evidence.js";
import { APPROVE_REVIEW_REASON, saveWorkItemReview } from "./review-writes.js";
import { itemSequence, trackerUnavailable } from "./sequence-status.js";
import { addShipRoutes } from "./ship.js";
import { addStageAgentRoute, writeStageAgentWorkflow } from "./stage-agent.js";
import {
  activeStintIds,
  appendStintLog,
  readStint,
  reserveStintWorkItem,
  verifyStintWorktree,
} from "./stint-history.js";
import { readImplementGate } from "./implement-gate.js";
import { TicketRoundError } from "./ticket-round-error.js";
import { inspectTicketRound, recoveredCheckpoint } from "./ticket-recovery.js";
import { ticketConflictRecovery } from "./ticket-conflict.js";
import { addStintPermissionRoute } from "./stint-permissions.js";
import { ensureLocalIgnore, writeFirstStintWorkflow } from "./stint-repo-writes.js";
import {
  ticketsForDispatch,
  ticketMergeQueue,
  verifyRetrySource,
  mergeFinishedTicket,
  outstandingMerge,
  resolvedInWorktree,
} from "./ticket-merge.js";
import type { ProjectFilesReader } from "./work-item-files.js";
import { assertWorkflowUnchanged, saveGithubWorkflow } from "./workflow-writes.js";

function preparationIdentity(event: AgentPreparationEvent) {
  return JSON.stringify([
    event.agent,
    event.adapterVersion,
    event.cacheKey,
    event.lockDigest,
    event.source,
    event.executable?.path,
    event.executable?.version,
    event.executable?.identity,
  ]);
}

class SourceConfirmationRequired extends Error {
  constructor() {
    super("source-confirmation-required");
  }
}

export type StintServerOptions = {
  launchAgent?: AgentLauncher;
  agentRegistry?: AgentRegistry;
  handoffTimeoutMs?: number;
  recoverySetupTimeoutMs?: number;
  recoveryProcessScan?: Parameters<typeof stopStintProcesses>[5];
  prepareAgent?: (options: AgentPreparationOptions) => Promise<PreparedAgent>;
  modelCatalogPath?: string;
  sourceConfirmationDirectory?: string;
};

type ActiveStint = {
  id: string;
  workItem: string;
  localTicket?: number;
  briefBlockers?: readonly number[];
  awaitingMerge?: boolean;
  attemptId?: string;
  handle?: AgentStint;
  startReady?: boolean;
  completion?: Promise<void>;
  preparation?: Promise<void>;
  cleanupChecked?: Promise<void>;
  setupCancellation?: AbortController;
  dependencySetupStarted?: boolean;
  stopRequested?: boolean;
  stopRecorded?: boolean;
  releaseOwnership?: () => void;
  ending?: boolean;
  suspending?: boolean;
  interrupting?: boolean;
  turnInterrupt?: Promise<boolean>;
  interruptIds?: Map<string, Promise<boolean>>;
  turnWorking?: boolean;
  recordInterrupt?: (kind: "requested" | "failed" | "landed") => void;
  suspend?: () => Promise<void> | undefined;
  recoveryBlocked?: boolean;
  cleanupReason?: string;
  startupCleanupBlocked?: boolean;
  retryRecovery?: () => Promise<void>;
  recoveryRetrying?: boolean;
  retryCleanup?: () => Promise<void>;
  ownsRecoveryReservation?: boolean;
  confirmSource?: () => void;
  recordStop?: () => void;
  conversational?: boolean;
  finishing?: boolean;
  queue?: { id: string; text: string }[];
  accepted?: Map<string, string>;
  waiter?: (action: { kind: "reply"; id: string; text: string } | { kind: "finish" }) => void;
  appendConversation?: (event: Stint["events"][number]) => void;
  recordReply?: (id: string) => void;
};

function prepareLogs(root: string, name = "stints") {
  ensureLocalIgnore(root);
  let directory = root;
  for (const part of [".stintwork", "local", name]) {
    directory = join(directory, part);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink()))
      throw new CoreTextError({ code: "stint.logDirectories" });
    if (!stat) mkdirSync(directory);
  }
  return { directory };
}

export function addStintRoutes(
  app: Hono,
  root: string,
  readProjectFiles: ProjectFilesReader,
  options: StintServerOptions,
  broadcast: (message: StintLiveMessage) => void,
  refreshNow: (paths?: readonly string[]) => void,
  isChecking: (slug: string) => boolean = () => false,
  readReviewEvidence?: ReviewEvidenceReader,
  warn: (warning: Warning) => void = () => {},
  githubSource?: GithubBriefSource,
  refreshGithubDetail?: (number: number) => Promise<boolean>,
  checks?: ReturnType<typeof createChecks>,
  approvalWatcher?: (slug: string, paths?: readonly string[]) => void,
) {
  const approvalRefresh = new AsyncLocalStorage<{ dirty: boolean; active: boolean }>();
  const refresh = (paths?: readonly string[]) => {
    const scope = approvalRefresh.getStore();
    if (scope?.active) scope.dirty = true;
    else refreshNow(paths);
  };
  const flushApproval = () => {
    const scope = approvalRefresh.getStore();
    if (scope) scope.dirty = false;
    refreshNow();
  };
  const confirmationDirectory =
    options.sourceConfirmationDirectory ?? dirname(agentCacheDirectory());
  const registry = options.agentRegistry ?? createAgentRegistry();
  const catalog = createModelCatalog(options.modelCatalogPath);
  function workItemSettings(slug: string, ...args: Parameters<typeof nextStartSettings>) {
    const settings = nextStartSettings(...args);
    const permissionLevel = readWorkItemPermission(root, slug);
    return permissionLevel ? { ...settings, permissionLevel } : settings;
  }
  function agentForModel(model: string): string | undefined {
    const matches = [...registry.keys()].filter((agent) =>
      settingOption(catalog.entries[agent]?.options ?? [], "model")?.options.some(
        (entry) => entry.value === model,
      ),
    );
    return matches.length === 1 ? matches[0] : undefined;
  }
  let backfilled = false;
  const modelLoads = new Map<string, Promise<{ status: number; body: Record<string, unknown> }>>();
  const quietModelLoads = new Map<
    string,
    { controller: AbortController; done: Promise<unknown> }
  >();
  app.get("/api/agents/models", (context) => {
    if (!backfilled && [...registry.keys()].some((id) => !catalog.entries[id])) {
      backfilled = true;
      const loadedAgents = new Set(Object.keys(catalog.entries));
      for (const stint of [...indexStints(createNodeRepoFiles(root)).stints].sort((a, b) =>
        b.startedAt.localeCompare(a.startedAt),
      )) {
        if (loadedAgents.has(stint.agent)) continue;
        let first = true;
        for (const event of stint.events) {
          if (event.type === "other" && event.kind === "config_option_update") {
            catalog.record(stint.agent, event, true, first);
            first = false;
          }
        }
        if (catalog.entries[stint.agent]) loadedAgents.add(stint.agent);
      }
    }
    const latest = [...indexStints(readProjectFiles().files).stints]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .find(
        (stint) =>
          stintSettings(stint.events, stint.brief.permissionLevel ?? defaultPermissionLevel).applied
            .model,
      );
    const model =
      latest &&
      stintSettings(latest.events, latest.brief.permissionLevel ?? defaultPermissionLevel).applied
        .model;
    return context.json({
      agents: catalog.entries,
      ...(latest && model ? { lastChoice: { agent: latest.agent, model } } : {}),
    });
  });
  app.post("/api/agents/:id/models", async (context) => {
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
      Array.isArray(body) ||
      ("confirm" in body && typeof body.confirm !== "boolean") ||
      ("quiet" in body && typeof body.quiet !== "boolean")
    )
      return context.json({ code: "invalid-request" }, 400);
    const id = context.req.param("id");
    const agent = registry.get(id);
    if (!agent) return context.json({ code: "agent-not-found" }, 404);
    if (!("confirm" in body && body.confirm === true)) {
      const pending = modelLoads.get(`${id}:true`);
      if (pending) {
        const result = await pending;
        return context.json(result.body, result.status === 200 ? 200 : 409);
      }
    }
    if ("confirm" in body && body.confirm === true) {
      const pending = modelLoads.get(`${id}:false`);
      if (pending) {
        const result = await pending;
        if (result.status === 200) return context.json(result.body, 200);
      }
    }
    const loadKey = `${id}:${"confirm" in body && body.confirm === true}`;
    let loading = modelLoads.get(loadKey);
    if (!loading) {
      const controller = new AbortController();
      loading = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(
          () => controller.abort(),
          60_000,
        );
        let handle: AgentStint | undefined;
        let cancellation: Promise<void> | undefined;
        const stop = () => {
          if (handle) cancellation ??= handle.cancel().catch(() => {});
        };
        let first = true;
        let modelRead = false;
        let preparation: ReturnType<NonNullable<typeof agent.prepare>> | undefined;
        const aborted = new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
            once: true,
          });
        });
        try {
          preparation = agent.prepare?.({
            cwd: root,
            signal: controller.signal,
            beforePrepare: async (event) => {
              if (!("confirm" in body && body.confirm === true))
                throw Object.assign(new Error("download required"), { download: event });
              clearTimeout(timer);
              timer = undefined;
            },
            beforeUseCached: async (event) => {
              const records = await readSourceConfirmations(confirmationDirectory);
              if (
                records.some((record) => record.agent === event.agent) &&
                !isSourceConfirmed(records, event) &&
                !("confirm" in body && body.confirm === true)
              )
                throw Object.assign(new Error("source confirmation required"), { download: event });
            },
            onProgress: (event) => {
              if (event.phase === "smoke" && !timer)
                timer = setTimeout(() => controller.abort(), 60_000);
            },
            onConfigOptions: (configOptions) => {
              catalog.record(
                id,
                {
                  type: "other",
                  kind: "config_option_update",
                  update: { configOptions },
                },
                true,
                first,
              );
              first = false;
              modelRead ||= !!settingOption(
                stintConfigOptions([
                  { type: "other", kind: "config_option_update", update: { configOptions } },
                ]),
                "model",
              );
            },
            onModelOptionsProbe: (model, configOptions) =>
              catalog.record(id, {
                type: "other",
                kind: "model_options_probe",
                update: { model, configOptions },
              }),
          });
          const selected = await Promise.race([preparation, aborted]);
          if (selected && "adapterEntry" in selected)
            await recordSourceConfirmation(confirmationDirectory, {
              ...selected,
              phase: "selected",
            }).catch((error) => console.error("Failed to record agent source confirmation", error));
          if (!timer) timer = setTimeout(() => controller.abort(), 60_000);
          first = true;
          controller.signal.throwIfAborted();
          handle = agent.launch({
            agent: id,
            cwd: root,
            prompt: "",
            checkAvailability: true,
            probeModelOptions: true,
            ...(selected && "adapterEntry" in selected
              ? { preparedAgent: selected }
              : selected?.executable?.path
                ? { nativeExecutable: selected.executable.path }
                : {}),
            onEvent: (event) => {
              catalog.record(id, event, true, first);
              if (event.type === "other" && event.kind === "config_option_update") {
                first = false;
                modelRead ||= !!settingOption(stintConfigOptions([event]), "model");
              }
            },
          });
          controller.signal.addEventListener("abort", stop, { once: true });
          try {
            await Promise.race([handle.done, aborted]);
            controller.signal.throwIfAborted();
          } finally {
            controller.signal.removeEventListener("abort", stop);
          }
          return { status: 200, body: { catalog: catalog.entries[id] ?? null } };
        } catch (error) {
          if (controller.signal.aborted && modelRead)
            return { status: 200, body: { catalog: catalog.entries[id] } };
          if (error && typeof error === "object" && "download" in error)
            return { status: 409, body: { code: "download-required", download: error.download } };
          if (error instanceof AgentAuthenticationError)
            return { status: 409, body: { code: "login-required" } };
          if (
            error instanceof CoreTextError &&
            ["agent.grokMissing", "agent.antigravityMissing"].includes(error.coreText.code ?? "")
          )
            return { status: 409, body: { code: "missing-cli", reason: error.message } };
          return {
            status: 409,
            body: {
              code: controller.signal.aborted ? "timeout" : "load-failed",
              reason: errorText(error).text,
            },
          };
        } finally {
          clearTimeout(timer);
          stop();
          await cancellation;
          if (handle && controller.signal.aborted)
            await handle.done.catch((error) => {
              if (error instanceof ProcessOwnershipError) throw error;
            });
          if (controller.signal.aborted)
            await preparation?.catch((error) => {
              if (error instanceof ProcessOwnershipError) throw error;
            });
        }
      })();
      modelLoads.set(loadKey, loading);
      if ("quiet" in body && body.quiet === true)
        quietModelLoads.set(id, { controller, done: loading });
      const forget = () => {
        if (modelLoads.get(loadKey) === loading) modelLoads.delete(loadKey);
        if (quietModelLoads.get(id)?.controller === controller) quietModelLoads.delete(id);
      };
      void loading.then(forget, forget);
    }
    const result = await loading;
    return context.json(result.body, result.status === 200 ? 200 : 409);
  });
  const handoffTimeoutMs = options.handoffTimeoutMs ?? 90_000;
  if (!Number.isFinite(handoffTimeoutMs) || handoffTimeoutMs < 0)
    throw new Error("Handoff timeout must be a non-negative number of milliseconds.");
  const recoverySetupTimeoutMs = options.recoverySetupTimeoutMs ?? 60_000;
  if (!Number.isFinite(recoverySetupTimeoutMs) || recoverySetupTimeoutMs < 0)
    throw new Error("Recovery setup timeout must be a non-negative number of milliseconds.");
  // Actions address a stint. Workflow guards still reserve the entire work item.
  const active = new Map<string, ActiveStint>();
  function setWorkItemPermission(slug: string, level: PermissionLevel) {
    writeWorkItemPermission(root, slug, level);
    let failure: unknown;
    for (const state of active.values()) {
      if (
        state.workItem !== slug ||
        state.ending ||
        state.finishing ||
        state.suspending ||
        state.stopRequested ||
        !state.handle?.queueSetting ||
        !state.appendConversation
      )
        continue;
      try {
        const stint = readStint(stintFiles, state.id);
        if (!stint) continue;
        const settings = stintSettings(stint.events, stint.brief.permissionLevel ?? "edit-freely");
        if ((settings.pending.permissionLevel ?? settings.applied.permissionLevel) === level)
          continue;
        const cancel =
          settings.pending.permissionLevel !== undefined &&
          level === settings.applied.permissionLevel;
        state.appendConversation({
          type: "other",
          kind: cancel ? "settings_cancelled" : "settings_requested",
          update: {
            setting: "permissionLevel",
            value: level,
            requestedAt: new Date().toISOString(),
          },
        });
        state.handle.queueSetting("permissionLevel", cancel ? undefined : level);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
  }
  const activeFor = (slug: string) => [...active.values()].find((state) => state.workItem === slug);
  const blockedRounds = new Set<string>();
  const recoveringRounds = new Map<string, Promise<void>>();
  const hasActive = (slug: string) => blockedRounds.has(slug) || !!activeFor(slug);
  const enqueueMerge = ticketMergeQueue();
  // The on-disk owner excludes other servers. Only isolated ticket writers on
  // this server share it, through their final merge verification.
  const ticketOwners = new Map<string, { count: number; release: () => void }>();
  function claimOwner(slug: string, isolated: boolean) {
    const reserve = () => reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
    if (!isolated) return reserve();
    const owner = ticketOwners.get(slug) ?? { count: 0, release: reserve() };
    ticketOwners.set(slug, owner);
    owner.count++;
    return () => {
      if (--owner.count === 0) {
        ticketOwners.delete(slug);
        owner.release();
      }
    };
  }
  const stintFiles = createNodeRepoFiles(root);
  const conflicts = ticketConflictRecovery({
    root,
    files: stintFiles,
    readProjectFiles,
    enqueue: enqueueMerge,
    broadcast,
    refresh,
    fill: fillTicketPlaces,
    available: (slug, ticket) =>
      !startingIntents.has(slug) && !workflowWrites.has(slug) && availablePlace(slug, ticket),
    async launch(source, id) {
      const { workItem: slug, ticket, ticketMerge: merge } = source;
      if (!ticket || merge?.state !== "blocked" || !merge.before || !merge.conflict)
        throw new Error("Missing conflict evidence");
      const project = readProjectFiles();
      const indexed = indexStints(project.files);
      const snapshot = resolveProjectSnapshot(project, undefined, indexed);
      const item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item || item.stage !== source.stage || item.github || indexed.warnings.length)
        throw new Error("Cannot verify the Implement stage");
      const history = indexed.stints.filter((s) => s.workItem === slug);
      const agent =
        chosenModelAgent(history) ??
        stageAgent(item, source.stage, [...registry.values()], snapshot.workflows);
      const settings = workItemSettings(
        slug,
        history,
        indexed.stints,
        agent,
        snapshot.permissionLevel ?? defaultPermissionLevel,
        catalog.entries[agent]?.options,
      );
      const response = await startStint(
        new Context(new Request("http://localhost/api/stints", { method: "POST" })),
        { workItem: slug, ticket, agent, conversational: true, ...settings },
        {
          stage: source.stage,
          commit: merge.before,
          ticketResolution: { stintId: source.id, tip: merge.conflict.tip },
        },
        id,
      );
      if (!response.ok) {
        const failure = (await response.json()) as { reason?: string; code?: string };
        throw new Error(failure.reason ?? failure.code ?? "Could not start merge resolution");
      }
    },
    claim: (slug) => {
      if (blockedRounds.has(slug)) throw new Error("Ticket recovery is blocked");
      return claimOwner(slug, true);
    },
    warn: (error) =>
      warn({
        path: ".stintwork/local/stints/",
        ...coreTextFields(
          "message",
          coreText({ code: "server.ticketMergeFailed", params: { detail: String(error) } }),
        ),
      }),
  });
  for (const action of ["verify", "retry"])
    app.post(`/api/stints/:stintId/ticket-merge/${action}`, async (context) => {
      const origin = context.req.header("origin");
      if (origin && origin !== new URL(context.req.url).origin)
        return context.json({ code: "origin-mismatch" }, 403);
      if (
        context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return context.json({ code: "invalid-verification" }, 400);
      try {
        const retry = action === "retry" ? (await context.req.json()).resolutionId : undefined;
        if (action === "retry" && (typeof retry !== "string" || !retry))
          return context.json({ code: "invalid-retry" }, 400);
        const verified = await conflicts.verify(context.req.param("stintId"), retry);
        if (verified === undefined) return context.json({ code: "ticket-merge-unavailable" }, 409);
        return context.json({ verified }, retry && !verified ? 202 : 200);
      } catch {
        return context.json({ code: "ticket-merge-unavailable" }, 409);
      }
    });
  function availablePlace(slug: string, ticket?: number) {
    if (blockedRounds.has(slug)) return false;
    const peers = [...active.values()].filter((state) => state.workItem === slug);
    if (!peers.length) return true;
    return (
      !!ticket &&
      peers.every(
        (state) => state.localTicket && state.localTicket !== ticket && !state.recoveryBlocked,
      ) &&
      peers.filter((state) => !state.awaitingMerge).length < ticketStintLimit
    );
  }
  function githubWorkItem(slug: string) {
    return (
      /^github-\d+$/.test(slug) && githubSource?.getSnapshot().setup.tracker === "github-issues"
    );
  }
  function parallelTicket(intent: StartIntent) {
    return intent.scope && intent.scope.kind !== "ticket" && !githubWorkItem(intent.workItem)
      ? intent.ticket
      : undefined;
  }
  function conversationTarget(id: string, attemptId?: string) {
    const state = active.get(id);
    if (state?.recoveryBlocked || (attemptId !== undefined && state?.attemptId !== attemptId))
      return;
    return state;
  }
  app.get("/api/work-items/:slug/next-start", (context) => {
    try {
      return context.json(readStartIntent(root, context.req.param("slug")) ?? null);
    } catch {
      return context.json({ code: "next-start-unavailable" }, 503);
    }
  });
  const closingStages = new Set<string>();
  app.get("/api/work-items/:slug/close-stage", async (context) => {
    const slug = context.req.param("slug");
    const project = readProjectFiles();
    const indexed = indexStints(project.files);
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot, indexed);
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    if (!item) return context.json({ code: "work-item-not-found" }, 404);
    let progress: CloseProgress | undefined;
    try {
      progress = readCloseProgress(root, slug);
      if (
        progress &&
        !readProjectFiles.missingWorktree?.(slug) &&
        !closingStages.has(slug) &&
        (progress.stage !== item.stage ||
          staleCloseProgress(progress, item, snapshot.workflows[item.workflow].stages))
      ) {
        discardCloseProgress(root, slug);
        progress = undefined;
      }
    } catch (error) {
      return context.json({ code: "close-progress-unavailable", reason: String(error) }, 503);
    }
    const stages = snapshot.workflows[item.workflow].stages;
    const position = stages.findIndex((stage) => stage.id === item.stage);
    const stage = stages[position];
    if (stage?.gate === "evidence") readReviewEvidence?.(project, snapshot, indexed.stints);
    let closing: ReturnType<typeof gateClosingSet>;
    const indexedStints = indexed.stints;
    readImplementGate(item, snapshot.workflows, project.worktreePaths.get(slug), indexedStints);
    const ticketGate = implementTicketGate(item, snapshot.workflows);
    await yieldImmediate();
    try {
      closing = gateClosingSet(
        item,
        snapshot.workflows,
        indexedStints,
        project.worktreePaths.get(slug),
        stage?.gate === "evidence",
      );
    } catch (error) {
      return context.json({ code: "preview-failed", error: String(error) }, 409);
    }
    const selectedIds = new Set(closing.stints.map(({ id }) => id));
    const selected = indexedStints
      .filter(({ id }) => selectedIds.has(id))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
    const latest = selected.find((entry) => entry.id === ticketGate?.source?.id) ?? selected.at(-1);
    const stint = selected.find((entry) => entry.status === "running") ?? latest;
    const blockers: string[] = [];
    if (outstandingMerge(indexedStints, slug) || conflictState(project.worktreePaths.get(slug)))
      blockers.push("merge-in-progress");
    if (!stage || !stages[position + 1] || stage.gate === "merge") blockers.push("not-manual-gate");
    if (!stint) blockers.push("no-stage-stint");
    else if (stint.status === "running") {
      const state = activeFor(slug);
      if (pendingStintPermissions(stint).length) blockers.push("permission-pending");
      if (pendingStintQuestions(stint).length) blockers.push("question-pending");
      if (
        stint.events.some(
          (event) => event.type === "developer_message" && event.delivery === "queued",
        )
      )
        blockers.push("reply-queued");
      if (
        (!state?.waiter || state.finishing || state.ending) &&
        (!state?.cleanupReason || state.retryRecovery)
      )
        blockers.push("agent-working");
    } else if (stint.status !== "finished" && stint.status !== "stopped")
      blockers.push("stint-not-ended");
    else {
      if (!stint.checkpointCommit) blockers.push("checkpoint-missing");
      if (!stint.handoff) blockers.push("handoff-missing");
    }
    if (selected.filter((entry) => entry.status === "running").length > 1)
      blockers.push("multiple-running-stints");
    if (latest && latest !== stint && latest.status !== "running") {
      if (latest.status !== "finished" && latest.status !== "stopped")
        blockers.push("stint-not-ended");
      if (!latest.checkpointCommit) blockers.push("checkpoint-missing");
      if (!latest.handoff) blockers.push("handoff-missing");
    }
    const requirements = gateReadiness(item, snapshot.workflows).conditions;
    if (
      (ticketGate && (blockedRounds.has(slug) || startingIntents.has(slug))) ||
      (stage?.gate !== "evidence" &&
        requirements.some((condition) => condition.id !== "memory" && !condition.ready))
    )
      blockers.push("gate-requirements-unmet");
    if (item.merged) blockers.push("work-item-shipped");
    const worktree = project.worktreePaths.get(slug);
    if (!worktree) blockers.push("worktree-unavailable");
    try {
      const { proposals, unresolvedItems, groups } = closing;
      return context.json({
        stage: item.stage,
        nextStage: stages[position + 1]?.id ?? null,
        next: nextStageChoice(
          item,
          snapshot.workflows,
          [...registry.values()],
          indexedStints.filter((entry) => entry.workItem === slug),
          [...snapshot.warnings, ...project.warnings],
        ),
        blockers,
        proposals,
        unresolved: unresolvedItems.length === 1 ? unresolvedItems[0].unresolved : null,
        unresolvedItems,
        groups,
        canClose: blockers.length === 0,
        ...(activeFor(slug)?.cleanupReason && !activeFor(slug)?.retryRecovery
          ? { cleanupReason: activeFor(slug)?.cleanupReason }
          : {}),
        ...(activeFor(slug)?.retryRecovery
          ? { recoveryCleanupReason: activeFor(slug)?.cleanupReason }
          : {}),
        requirements,
        ...(progress ? { progress } : {}),
      });
    } catch (error) {
      return context.json({ code: "preview-failed", error: String(error) }, 409);
    }
  });
  function intentResponse(intent: StartIntent) {
    return {
      state: intent.state,
      stage: intent.targetStage,
      agent: intent.agent,
      ...(intent.stintId ? { stintId: intent.stintId } : {}),
      ...(intent.lastFailure ? { reason: intent.lastFailure.code } : {}),
    };
  }
  function checkpointMoved(intent: StartIntent): boolean {
    if (!intent.cause.reReview) return false;
    const worktree = readProjectFiles().worktreePaths.get(intent.workItem);
    if (!worktree) return false;
    try {
      const item = resolveProjectSnapshot(
        readProjectFiles(),
        githubSource?.getSnapshot,
      ).workItems.find((candidate) => candidate.slug === intent.workItem);
      return (
        !item ||
        !sameWork(
          worktree,
          item,
          intent.cause.commit,
          execFileSync("git", ["rev-parse", "HEAD"], { cwd: worktree, encoding: "utf8" }).trim(),
        )
      );
    } catch {
      return false;
    }
  }
  function recordMovedCheckpoint(intent: StartIntent): boolean {
    if (!checkpointMoved(intent)) return false;
    const release = reserveStintWorkItem(
      prepareLogs(root, "stint-owners").directory,
      intent.workItem,
    );
    try {
      const current = readStartIntent(root, intent.workItem);
      if (current?.startId === intent.startId && current.state === intent.state) {
        writeStartIntent(
          root,
          transitionStartIntent(current, { type: "failed", code: "checkpoint-moved" }),
        );
        refresh();
      }
    } finally {
      release();
    }
    return true;
  }
  function approvalCurrent(intent: StartIntent): boolean {
    const project = readProjectFiles();
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
    projectLocalApprovals(snapshot, root, project);
    const item = snapshot.workItems.find((candidate) => candidate.slug === intent.workItem);
    if (!item || item.stage !== intent.targetStage || item.merged) return false;
    if (intent.cause.create) {
      const first = snapshot.workflows[item.workflow]?.stages[0];
      const indexed = indexStints(project.files);
      return (
        !!first &&
        first.id === item.stage &&
        intent.cause.stage === first.id &&
        !indexed.warnings.length &&
        !indexed.stints.some(
          (stint) =>
            stint.workItem === item.slug &&
            !(
              intent.attempts.some(({ id }) => id === stint.id) &&
              (stint.status === "preparation-failed" ||
                (intent.state === "starting" && stint.id === intent.attempts.at(-1)?.id))
            ),
        )
      );
    }
    if (intent.cause.reReview) {
      if (intent.cause.stage !== item.stage || indexStints(project.files).warnings.length)
        return false;
      const selected = gateStints(item, snapshot.workflows);
      const latest = selected.at(-1);
      const ownAttempt =
        intent.state === "starting" &&
        latest?.status === "running" &&
        latest.id === intent.attempts.at(-1)?.id;
      const fix = ownAttempt ? selected.at(-2) : latest;
      if (
        fix?.kind !== "fix" ||
        fix.id !== intent.cause.reReview.fixStintId ||
        fix.status !== "finished" ||
        !fix.checkpointCommit ||
        (fix.checkpointCommit !== intent.cause.commit &&
          fix.checkpointCommit !== intent.cause.reReview.movedFrom) ||
        !fix.handoff ||
        hasUnresolvedHandoff(fix.handoff.unresolved)
      )
        return false;
      const worktree = project.worktreePaths.get(item.slug);
      if (!worktree) return false;
      try {
        return sameWork(
          worktree,
          item,
          intent.cause.commit,
          execFileSync("git", ["rev-parse", "HEAD"], { cwd: worktree, encoding: "utf8" }).trim(),
        );
      } catch {
        return false;
      }
    }
    if (intent.kind === "fix") {
      if (intent.cause.automaticFix) {
        if (intent.cause.stage !== item.stage || indexStints(project.files).warnings.length)
          return false;
        const selected = gateStints(item, snapshot.workflows);
        const activeAttempt = intent.state === "starting" ? intent.attempts.at(-1)?.id : undefined;
        const preceding = selected.filter((stint) => stint.id !== activeAttempt);
        const review = preceding.at(-1);
        const automatic = intent.cause.automaticFix;
        const standing = reviewStanding(preceding, item.reviewDecisions ?? [], item.stage);
        const open = standing.open;
        return (
          standing.automaticFixes < 3 &&
          review?.id === automatic.reviewStintId &&
          review.status === "finished" &&
          review.checkpointCommit === intent.cause.commit &&
          review.findings?.commit === automatic.reportCommit &&
          createHash("sha256").update(JSON.stringify(review.findings)).digest("hex") ===
            automatic.reportDigest &&
          !!open?.length &&
          open.length === intent.findingIds?.length &&
          open.every((finding) => intent.findingIds?.includes(finding.id))
        );
      }
      const worktree = project.worktreePaths.get(item.slug);
      if (!worktree || intent.cause.stage !== item.stage || !intent.cause.reviewNote) return false;
      try {
        const text = execFileSync("git", ["show", `HEAD:.scratch/${item.slug}/review.yaml`], {
          cwd: worktree,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        });
        return (
          parseReviewDeveloperNotes(text).some(({ id }) => id === intent.cause.reviewNote) &&
          (intent.findingIds ?? []).every((id) =>
            parseReviewDecisions(text).some(
              (decision) =>
                decision.kind === "finding" &&
                decision.id === id &&
                decision.status === "sent-back",
            ),
          )
        );
      } catch {
        return false;
      }
    }
    if (intent.cause.ticket !== undefined) {
      if (intent.cause.stage !== item.stage) return false;
      const worktree = project.worktreePaths.get(item.slug);
      if (!worktree || !/^[a-f0-9]{40,64}$/i.test(intent.cause.commit)) return false;
      try {
        execFileSync("git", ["cat-file", "-e", `${intent.cause.commit}^{commit}`], {
          cwd: worktree,
          stdio: "ignore",
        });
        return true;
      } catch {
        return false;
      }
    }
    const approval = item.stages[intent.cause.stage]?.approved;
    if (
      !approval ||
      typeof approval !== "object" ||
      !("commit" in approval) ||
      approval.commit !== intent.cause.commit ||
      ("state" in approval && approval.state !== "current")
    )
      return false;
    const stages = snapshot.workflows[item.workflow]?.stages;
    if (!stages || approvalReopenState(item.stages, stages, intent.cause.stage) !== "current")
      return false;
    if (
      item.github &&
      (item.github.stale ||
        snapshot.attentionItems.some(
          (entry) => entry.workItem === item.slug && entry.kind === "approval-stale",
        ))
    )
      return false;
    return true;
  }
  function attemptInactive(intent: StartIntent): boolean {
    if (
      !availablePlace(intent.workItem, parallelTicket(intent)) ||
      startingIntents.has(intent.workItem)
    )
      return false;
    let release: (() => void) | undefined;
    try {
      release = claimOwner(intent.workItem, !!parallelTicket(intent));
      const attempt = intent.attempts.at(-1);
      const id = attempt?.id;
      if (!id) return true;
      if (attempt.marker !== `stintwork-${id}`) return false;
      const path = `.stintwork/local/stints/${id}.jsonl`;
      const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.isSymbolicLink())) return false;
      const raw = stintFiles.read(path);
      if (stat && raw === undefined) return false;
      if (raw !== undefined) {
        const parsed = readStint(stintFiles, id);
        if (!parsed || parsed.status === "running") return false;
      }
      return !systemProcesses.read().some((row) => row.command.includes(attempt.marker as string));
    } catch {
      return false;
    } finally {
      release?.();
    }
  }
  function reserveAndDispatch(
    intent: StartIntent,
    expectedState = intent.state,
    replace?: StartIntent | null,
    preparation?: unknown,
  ) {
    if (readProjectFiles.missingWorktree?.(intent.workItem))
      throw new Error("Worktree restoration required");
    const member = parallelTicket(intent);
    if (!availablePlace(intent.workItem, member) || startingIntents.has(intent.workItem))
      throw new Error("A stint is already active");
    const release = claimOwner(intent.workItem, !!member);
    let reserved: StartIntent;
    try {
      const current = readStartIntent(root, intent.workItem);
      if (replace !== undefined) {
        if (
          (current?.startId ?? null) !== (replace?.startId ?? null) ||
          (current?.state ?? null) !== (replace?.state ?? null)
        )
          throw new Error("Start intent changed while reserving");
      } else if (!current || current.startId !== intent.startId || current.state !== expectedState)
        throw new Error("Start intent changed while reserving");
      reserved = transitionStartIntent(intent, { type: "reserve", attemptId: randomUUID() });
      writeStartIntent(root, reserved);
    } finally {
      release();
    }
    refresh();
    dispatchStart(reserved, preparation);
    return reserved;
  }
  function ticketStartSettings(
    slug: string,
    fallback: string,
    permission: PermissionLevel,
    stints: Stint[],
  ) {
    const history = stints.filter((stint) => stint.workItem === slug);
    const agent = chosenModelAgent(history) ?? fallback;
    return {
      agent,
      settings: workItemSettings(
        slug,
        history,
        stints,
        agent,
        permission,
        catalog.entries[agent]?.options,
      ),
    };
  }
  app.post("/api/work-items/:slug/next-start/retry", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-retry" }, 400);
    let intent = readStartIntent(root, context.req.param("slug"));
    if (!intent) return context.json({ code: "intent-not-found" }, 404);
    const expected = context.req.header("x-stintwork-start");
    if (
      expected &&
      expected !== encodeURIComponent(JSON.stringify([intent.startId, intent.attempts.at(-1)?.id]))
    )
      return context.json({ code: "intent-changed-or-owned" }, 409);
    if (
      !["blocked", "failed", "uncertain"].includes(intent.state) ||
      startingIntents.has(intent.workItem) ||
      intent.lastFailure?.code === "checkpoint-moved"
    )
      return context.json({ code: "intent-not-retryable" }, 409);
    if (intent.state !== "uncertain" && recordMovedCheckpoint(intent))
      return context.json({ code: "intent-not-retryable" }, 409);
    if (!approvalCurrent(intent)) return context.json({ code: "approval-stale" }, 409);
    if (intent.state === "uncertain") {
      const id = intent.attempts.at(-1)?.id;
      if (id && stintFiles.read(`.stintwork/local/stints/${id}.jsonl`) !== undefined) {
        const stint = readStint(stintFiles, id);
        if (
          stint &&
          stint.workItem === intent.workItem &&
          stint.stage === intent.targetStage &&
          stint.cause?.stage === intent.cause.stage &&
          stint.cause.commit === intent.cause.commit
        ) {
          writeStartIntent(root, transitionStartIntent(intent, { type: "found", stintId: id }));
          refresh();
          return context.json({ code: "stint-already-started", stintId: id }, 409);
        }
        return context.json({ code: "stint-log-unverifiable" }, 409);
      }
    }
    if (!attemptInactive(intent)) return context.json({ code: "attempt-active-or-unknown" }, 409);
    if (intent.ticket && !githubWorkItem(intent.workItem)) {
      if (!ticketStillEligible(intent.workItem, intent.ticket, intent.scope))
        return context.json({ code: "invalid-scope" }, 409);
      const indexed = indexStints(readProjectFiles().files);
      if (indexed.warnings.length) return context.json({ code: "intent-not-retryable" }, 409);
      intent = {
        ...intent,
        ...ticketStartSettings(
          intent.workItem,
          intent.agent,
          intent.settings.permissionLevel,
          indexed.stints,
        ),
      };
    }
    let preparation: unknown;
    if (intent.lastFailure?.code === "agent-not-prepared") {
      let body: unknown;
      try {
        const text = await context.req.text();
        body = text ? JSON.parse(text) : {};
      } catch {
        return context.json({ code: "invalid-retry" }, 400);
      }
      if (
        body &&
        typeof body === "object" &&
        "confirm" in body &&
        body.confirm === true &&
        "preparation" in body &&
        body.preparation &&
        typeof body.preparation === "object"
      ) {
        preparation = body.preparation;
      } else {
        const agent = registry.get(intent.agent);
        const prepareAgent = options.prepareAgent;
        const prepare =
          prepareAgent && (intent.agent === "codex" || intent.agent === "claude")
            ? (input: Omit<AgentPreparationOptions, "agent">) =>
                prepareAgent({ ...input, agent: intent.agent as "codex" | "claude" })
            : options.launchAgent
              ? undefined
              : agent?.prepare;
        if (!prepare) return context.json({ code: "agent-unavailable" }, 409);
        try {
          preparation = await prepare({
            cwd: root,
            beforePrepare: async (event) => {
              throw { preparation: event };
            },
            beforeUseCached: async (event) => {
              const records = await readSourceConfirmations(confirmationDirectory);
              if (
                records.some((record) => record.agent === event.agent) &&
                !isSourceConfirmed(records, event)
              )
                throw { preparation: event };
            },
          });
        } catch (error) {
          if (!error || typeof error !== "object" || !("preparation" in error))
            return context.json({ code: "preparation-failed", reason: errorText(error).text }, 409);
          const selection = error.preparation as AgentPreparationEvent;
          if (!isSourceConfirmed(await readSourceConfirmations(confirmationDirectory), selection))
            return context.json({ code: "agent-not-prepared", preparation: selection }, 409);
          preparation = selection;
        }
      }
    }
    const ready =
      intent.state === "uncertain"
        ? transitionStartIntent(intent, { type: "inactive" })
        : transitionStartIntent(intent, { type: "retry", inactive: true });
    const authorized =
      context.req.header("x-stintwork-sequence-resume") === "1"
        ? { ...ready, cause: { ...ready.cause, resume: true as const } }
        : ready;
    try {
      return context.json(
        intentResponse(reserveAndDispatch(authorized, intent.state, undefined, preparation)),
        202,
      );
    } catch {
      if (startingIntents.has(intent.workItem))
        return context.json({ code: "intent-not-retryable" }, 409);
      return context.json({ code: "intent-changed-or-owned" }, 409);
    }
  });
  const resumingSequences = new Set<string>();
  function resolveTicketScope(
    value: unknown,
    tickets: Parameters<typeof selectNextTicket>[0],
    round: number,
  ): NonNullable<StartIntent["scope"]> | null {
    if (value === undefined) return { kind: "all" };
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const scope = value as Record<string, unknown>;
    if (scope.kind === "all") return { kind: "all" };
    if (!tickets) return null;
    const ready = eligibleTickets(tickets).map((ticket) => ticket.number);
    if (scope.kind === "ticket" && typeof scope.ticket === "number" && ready.includes(scope.ticket))
      return { kind: "ticket", ticket: scope.ticket };
    if (scope.kind === "round" && ready.length) {
      // Older callers request the current round without sending a preview.
      if (scope.tickets !== undefined && JSON.stringify(scope.tickets) !== JSON.stringify(ready))
        return null;
      return { kind: "round", tickets: ready, round };
    }
    return null;
  }
  app.post("/api/work-items/:slug/sequence/resume", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-resume" }, 400);
    const slug = context.req.param("slug");
    const body: unknown = await context.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return context.json({ code: "invalid-resume" }, 400);
    if (resumingSequences.has(slug)) return context.json({ code: "resume-in-progress" }, 409);
    resumingSequences.add(slug);
    try {
      const project = readProjectFiles();
      const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
      snapshot.warnings.push(...project.warnings);
      const item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item) return context.json({ code: "work-item-not-found" }, 404);
      if (!item.stage || item.merged) return context.json({ code: "sequence-not-paused" }, 409);
      item.nextStart = readStartIntent(root, slug);
      const indexed = indexStints(project.files);
      if (indexed.warnings.length) return context.json({ code: "stint-history-unavailable" }, 409);
      const history = indexed.stints;
      const status = itemSequence(item, snapshot, history);
      if (status?.state !== "paused" || hasActive(slug) || startingIntents.has(slug))
        return context.json({ code: "sequence-not-paused" }, 409);
      if (!project.worktreePaths.has(slug))
        return context.json({ state: "paused", reason: "tracker-unavailable" }, 409);
      const expected = context.req.header("x-stintwork-start");
      if (expected && status.reason !== "start-failed")
        return context.json({ code: "intent-changed-or-owned" }, 409);
      if (status.reason === "start-failed") {
        if ("scope" in body) return context.json({ code: "intent-changed-or-owned" }, 409);
        return await app.request(
          new URL(`/api/work-items/${encodeURIComponent(slug)}/next-start/retry`, context.req.url),
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-stintwork-sequence-resume": "1",
              ...(expected ? { "x-stintwork-start": expected } : {}),
            },
            body: await context.req.text(),
          },
        );
      }
      if (
        status.reason === "tracker-unavailable" ||
        status.reason === "awaiting-merge" ||
        status.reason === "merge-blocked"
      )
        return context.json(status, 409);
      if (
        !item.github &&
        item.nextStart?.scope &&
        item.nextStart.scope.kind !== "all" &&
        !("scope" in body)
      )
        return context.json({ code: "scope-required" }, 409);
      const tickets = ticketsForSelection(item, item.stage, snapshot.workflows);
      const scope = resolveTicketScope(
        (body as Record<string, unknown>).scope,
        tickets,
        item.nextStart?.scope?.kind === "round" ? item.nextStart.scope.round + 1 : 1,
      );
      if (!scope) return context.json({ code: "invalid-scope" }, 400);
      // An unscoped retry targets the ended stint. A new scope always selects for itself.
      const retryPrevious =
        !("scope" in body) && (status.reason === "stint-ended" || status.reason === "stint-failed");
      const selection = selectNextTicket(
        retryPrevious || scope.kind === "ticket"
          ? tickets
          : ticketsForDispatch(item, item.stage, snapshot.workflows),
        retryPrevious ? { kind: "ticket", ticket: status.ticket } : scope,
      );
      if (selection.kind !== "ready") return context.json(status, 409);
      const ticket = selection.ticket;
      const worktree = project.worktreePaths.get(slug);
      if (!worktree) return context.json({ code: "worktree-unavailable" }, 409);
      const commit = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: worktree,
        encoding: "utf8",
      }).trim();
      const agent =
        chosenModelAgent(history.filter((entry) => entry.workItem === slug)) ??
        stageAgent(item, item.stage, [...registry.values()], snapshot.workflows);
      const intent: StartIntent = {
        workItem: slug,
        cause: { stage: item.stage, commit, ticket, resume: true },
        targetStage: item.stage,
        ticket,
        scope,
        ...ticketBaseline(item, item.stage, snapshot.workflows),
        agent,
        settings: workItemSettings(
          slug,
          history.filter((entry) => entry.workItem === slug),
          history,
          agent,
          snapshot.permissionLevel ?? defaultPermissionLevel,
          catalog.entries[agent]?.options,
        ),
        startId: randomUUID(),
        state: "ready",
        attempts: [],
      };
      return context.json(
        intentResponse(reserveAndDispatch(intent, intent.state, item.nextStart ?? null)),
        202,
      );
    } catch {
      return context.json({ code: "resume-unavailable" }, 409);
    } finally {
      resumingSequences.delete(slug);
    }
  });
  const startingIntents = new Map<string, Promise<void>>();
  const checkingIntents = new Map<string, Promise<void>>();
  app.post("/api/work-items/:slug/review-current", (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-request" }, 400);
    const slug = context.req.param("slug");
    let release: () => void;
    try {
      release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
    } catch {
      return context.json({ code: "work-item-busy" }, 409);
    }
    try {
      const prior = readStartIntent(root, slug);
      const project = readProjectFiles();
      const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
      const item = snapshot.workItems.find((candidate) => candidate.slug === slug);
      const worktree = project.worktreePaths.get(slug);
      if (
        !item ||
        !item.stage ||
        !worktree ||
        !checks ||
        snapshot.workflows[item.workflow]?.stages.find((stage) => stage.id === item.stage)?.gate !==
          "evidence"
      )
        return context.json({ code: "review-unavailable" }, 409);
      if (
        hasActive(slug) ||
        item.activeStint ||
        isChecking(slug) ||
        checkingIntents.has(slug) ||
        startingIntents.has(slug) ||
        outstandingMerge(indexStints(project.files).stints, slug) ||
        conflictState(worktree)
      )
        return context.json({ code: "work-item-busy" }, 409);
      const fix = gateStints(item, snapshot.workflows).at(-1);
      if (
        !prior ||
        prior.state !== "failed" ||
        prior.lastFailure?.code !== "checkpoint-moved" ||
        !prior.cause.reReview ||
        fix?.kind !== "fix" ||
        fix.status !== "finished" ||
        fix.id !== prior.cause.reReview.fixStintId ||
        !fix.checkpointCommit ||
        (fix.checkpointCommit !== prior.cause.commit &&
          fix.checkpointCommit !== prior.cause.reReview.movedFrom)
      )
        return context.json({ code: "intent-not-reviewable" }, 409);
      const paths = execFileSync(
        "git",
        ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
        { cwd: worktree, encoding: "utf8" },
      )
        .split("\0")
        .filter(Boolean);
      if (
        paths.some(
          (entry) =>
            entry.length < 4 ||
            entry[0] === "R" ||
            entry[1] === "R" ||
            !isOwnRecordPath(item, entry.slice(3)),
        )
      )
        return context.json({ code: "worktree-dirty" }, 409);
      const commit = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: worktree,
        encoding: "utf8",
      }).trim();
      const intent: StartIntent = {
        ...prior,
        cause: {
          stage: item.stage,
          commit,
          reReview: { fixStintId: fix.id, movedFrom: fix.checkpointCommit },
        },
        startId: randomUUID(),
        state: "close-pending",
        attempts: [],
        lastFailure: undefined,
      };
      if (!approvalCurrent(intent)) return context.json({ code: "approval-stale" }, 409);
      writeStartIntent(root, intent);
      refresh();
      startReReview(intent);
      return context.json(intentResponse(intent), 202);
    } catch {
      return context.json({ code: "review-unavailable" }, 409);
    } finally {
      release();
    }
  });
  function startReReview(intent: StartIntent) {
    if (!checks || checkingIntents.has(intent.workItem)) return;
    const task = (async () => {
      await startingIntents.get(intent.workItem);
      if (closing || recordMovedCheckpoint(intent) || !approvalCurrent(intent)) return;
      const project = readProjectFiles();
      const worktree = project.worktreePaths.get(intent.workItem);
      if (!worktree) throw new Error("Worktree unavailable");
      if (checks.commands().length) {
        checks.start(
          intent.workItem,
          worktree,
          {
            id: intent.startId,
            commit: intent.cause.commit,
            fixStintId: intent.cause.reReview?.fixStintId,
          },
          resolveProjectSnapshot(project, githubSource?.getSnapshot).workItems.find(
            (item) => item.slug === intent.workItem,
          )?.github,
        );
        refresh();
        await checks.wait(intent.workItem);
      }
      if (closing || recordMovedCheckpoint(intent) || !approvalCurrent(intent)) return;
      reserveAndDispatch(transitionStartIntent(intent, { type: "approved" }), "close-pending");
    })()
      .catch((error) => {
        if (!recordMovedCheckpoint(intent)) console.error("Could not run re-review checks:", error);
      })
      .finally(() => checkingIntents.delete(intent.workItem));
    checkingIntents.set(intent.workItem, task);
  }
  // Agent preparation and dependency setup can outlive the snapshot that authorized a start.
  function ticketStillEligible(
    slug: string,
    number: number,
    scope?: StartIntent["scope"],
    briefBlockers?: readonly number[],
  ) {
    const project = readProjectFiles();
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
    snapshot.warnings.push(...project.warnings);
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    if (
      !item ||
      !project.worktreePaths.has(slug) ||
      conflictState(project.worktreePaths.get(slug)) ||
      trackerUnavailable(item, snapshot, true)
    )
      return false;
    item.nextStart = readStartIntent(root, slug);
    const candidate = eligibleTickets(
      ticketsForSelection(item, item.stage, snapshot.workflows),
      scope,
    ).find((ticket) => ticket.number === number);
    if (!candidate) return false;
    // Even a change between two resolved blockers would leave the agent
    // working from a different set of handoffs than its ticket requires.
    if (
      briefBlockers &&
      (candidate.blockedBy.length !== briefBlockers.length ||
        briefBlockers.some((blocker) => !candidate.blockedBy.includes(blocker)))
    )
      return false;
    return !item.stints.some(
      ({ ticket, ticketMerge }) =>
        ticketMerge?.state === "blocked" || (ticketMerge?.state === "pending" && ticket === number),
    );
  }
  function checkTicketStart(
    slug: string,
    number: number,
    stage: string,
    briefBlockers?: readonly number[],
  ) {
    const intent = readStartIntent(root, slug);
    const scope = intent?.targetStage === stage ? intent.scope : undefined;
    if (!ticketStillEligible(slug, number, scope, briefBlockers))
      throw new CoreTextError({ code: "brief.ticketNotReady" });
  }
  function savePreparationFailure(
    started: Extract<StintLogEntry, { type: "started" }>,
    reason: CoreText,
  ) {
    const path = join(prepareLogs(root).directory, `${started.stint.id}.jsonl`);
    const at = started.at;
    const ended: StintLogEntry = {
      type: "ended",
      at,
      status: "preparation-failed",
      dependencySetupStarted: false,
      ...coreTextFields("error", reason),
    };
    writeFileSync(
      path,
      `${[started, ended].map((entry) => JSON.stringify(coreTextWire(entry))).join("\n")}\n`,
      { flag: "wx" },
    );
    refresh([path]);
  }

  // A reserved ticket can lose eligibility before there is even a brief.
  // Record the attempt so the next intent can move on without losing the pause.
  async function recordIneligibleTicket(intent: StartIntent, response: Response) {
    const ticket = !githubWorkItem(intent.workItem) ? intent.ticket : undefined;
    const id = intent.attempts.at(-1)?.id;
    if (!ticket || !id || response.status !== 409) return false;
    const { reasonMessage } = (await response.json()) as { reasonMessage?: unknown };
    if (
      !isCoreTextMessage(reasonMessage) ||
      !["brief.ticketNotReady", "brief.ticketResolved", "brief.blockedBy"].includes(
        reasonMessage.code,
      )
    )
      return false;
    const current = readStartIntent(root, intent.workItem);
    if (
      current?.state !== "starting" ||
      current.attempts.at(-1)?.id !== id ||
      !approvalCurrent(intent)
    )
      return false;
    savePreparationFailure(
      {
        type: "started",
        at: new Date().toISOString(),
        stint: {
          id,
          workItem: intent.workItem,
          stage: intent.targetStage,
          ticket,
          agent: intent.agent,
          cause: intent.cause,
          ticketScope: intent.scope,
          resolvedBeforeImplement: intent.resolvedBeforeImplement,
          worktree: { path: root, branch: `stintwork/${intent.workItem}` },
          baseCommit: intent.cause.commit,
          brief: { skill: null, pointers: [], changedPaths: [], lastHandoff: null, prompt: "" },
        },
      },
      coreText(reasonMessage),
    );
    return true;
  }

  function dispatchStart(reserved: StartIntent, preparation?: unknown) {
    if (startingIntents.has(reserved.workItem)) return;
    const task = Promise.resolve()
      .then(async () => {
        let intent = reserved;
        const slug = intent.workItem;
        const agent = intent.agent;
        const detached = new Context(
          new Request("http://localhost/api/stints", { method: "POST" }),
        );
        try {
          if (!approvalCurrent(intent)) {
            intent = transitionStartIntent(intent, {
              type: "failed",
              code: checkpointMoved(intent) ? "checkpoint-moved" : "approval-stale",
            });
            if (readStartIntent(root, slug)?.startId === intent.startId)
              writeStartIntent(root, intent);
            refresh();
            return;
          }
          const started = await startStint(
            detached,
            {
              workItem: slug,
              ticket: intent.ticket ?? null,
              agent,
              ...intent.settings,
              conversational: true,
            },
            intent.cause,
            intent.attempts.at(-1)?.id,
            preparation,
            intent.scope,
          );
          if (started.ok || (await recordIneligibleTicket(intent, started)))
            intent = transitionStartIntent(intent, {
              type: "started",
              stintId: intent.attempts.at(-1)?.id ?? intent.startId,
            });
          else if (!approvalCurrent(intent))
            intent = transitionStartIntent(intent, {
              type: "failed",
              code: checkpointMoved(intent) ? "checkpoint-moved" : "approval-stale",
            });
          else if (activeFor(slug)?.recoveryBlocked || activeFor(slug)?.cleanupReason)
            intent = transitionStartIntent(intent, {
              type: "uncertain",
              code: "process-ownership-unknown",
            });
          else {
            const kind = registry.get(agent)?.availability?.kind;
            const code = !registry.has(agent)
              ? "agent-unavailable"
              : kind === "login-required"
                ? "login-required"
                : kind === "not-prepared" || kind === "incompatible"
                  ? "agent-not-prepared"
                  : kind === "preparation-failed"
                    ? "preparation-failed"
                    : started.status === 409
                      ? "agent-unavailable"
                      : "start-failed";
            intent = transitionStartIntent(intent, {
              type:
                !intent.cause.create &&
                ["login-required", "agent-not-prepared", "agent-unavailable"].includes(code)
                  ? "blocked"
                  : "failed",
              code,
            });
          }
        } catch {
          intent = transitionStartIntent(intent, {
            type: "uncertain",
            code: "start-outcome-unknown",
          });
        }
        if (readStartIntent(root, slug)?.startId === intent.startId) writeStartIntent(root, intent);
        refresh();
      })
      .catch((error) => console.error("Could not dispatch next stint:", error))
      .finally(() => {
        startingIntents.delete(reserved.workItem);
        if (parallelTicket(reserved)) fillTicketPlaces(reserved.workItem);
      });
    startingIntents.set(reserved.workItem, task);
  }
  // One durable next-start intent at a time. As soon as a launch is
  // established, reserve the next member without waiting for a turn to end.
  function fillTicketPlaces(slug: string) {
    if (
      closing ||
      hasRestoreHold(root, slug) ||
      readProjectFiles.missingWorktree?.(slug) ||
      startingIntents.has(slug) ||
      recoveringRounds.has(slug) ||
      blockedRounds.has(slug)
    )
      return;
    try {
      const prior = readStartIntent(root, slug);
      if (!prior || !parallelTicket(prior) || prior.ticketTrackerPaused) return;
      // Replace a failed launch only once its own log can explain the pause.
      // Uncertain ownership and pending source confirmation keep their intent.
      if (prior.state !== "started" && prior.state !== "superseded") {
        if (prior.state !== "failed" && prior.state !== "blocked") return;
        const id = prior.attempts.at(-1)?.id;
        const failed = id && readStint(stintFiles, id);
        if (
          !failed ||
          failed.workItem !== slug ||
          failed.ticket !== prior.ticket ||
          failed.status !== "preparation-failed" ||
          !approvalCurrent(prior)
        )
          return;
      }
      const project = readProjectFiles();
      const indexed = indexStints(project.files);
      if (indexed.warnings.length) return;
      const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot, indexed);
      snapshot.warnings.push(...project.warnings);
      const item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (item && trackerUnavailable(item, snapshot, true)) {
        writeStartIntent(root, { ...prior, ticketTrackerPaused: true });
        refresh();
        return;
      }
      if (
        !item ||
        !project.worktreePaths.has(slug) ||
        item.github ||
        item.merged ||
        item.stage !== prior.targetStage ||
        conflictState(project.worktreePaths.get(slug))
      )
        return;
      const history = stageHistory(item, snapshot.workflows);
      if (prior.stintId && !history.some((s) => s.id === prior.stintId)) return;
      const pending = outstandingMerge(history, slug);
      if (pending?.ticketMerge?.state === "blocked") return;
      // Only settle the authorization when no peer or pending merge can release more work.
      const lastId =
        !pending && !history.some((s) => s.status === "running") ? history[0]?.id : undefined;
      if (lastId && ticketSelectionStarted(lastId)) return;
      const attempted = new Set(history.map((entry) => entry.ticket));
      const next = eligibleTickets(
        ticketsForSelection(item, item.stage, snapshot.workflows),
        prior.scope,
      ).find(({ number }) => !attempted.has(number) && availablePlace(slug, number));
      if (!next) {
        if (lastId)
          appendStintLog(join(root, `.stintwork/local/stints/${lastId}.jsonl`), {
            type: "event",
            at: new Date().toISOString(),
            event: { type: "other", kind: "sequence_selection_started", update: {} },
          });
        return;
      }
      reserveAndDispatch(
        {
          workItem: slug,
          targetStage: item.stage,
          ticket: next.number,
          scope: prior.scope,
          cause: prior.cause,
          ...ticketStartSettings(
            slug,
            prior.agent,
            snapshot.permissionLevel ?? defaultPermissionLevel,
            indexed.stints,
          ),
          startId: randomUUID(),
          state: "ready",
          attempts: [],
        },
        "ready",
        prior,
      );
    } catch (error) {
      warn({
        path: ".stintwork/local/next-start/",
        ...coreTextFields(
          "message",
          coreText({ code: "server.ticketStartFailed", params: { detail: String(error) } }),
        ),
      });
    }
  }
  function creationCommit(intent: StartIntent): string | undefined {
    try {
      const path = `.scratch/${intent.workItem}/workflow.yaml`;
      const git = (...args: string[]) =>
        execFileSync("git", args, {
          cwd: root,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
      const candidates = git(
        "log",
        "--format=%H",
        "--fixed-strings",
        `--grep=Stintwork-Create-Start: ${intent.startId}`,
        "HEAD",
        "--",
        path,
      )
        .split("\n")
        .filter(Boolean);
      return candidates.find((commit) => {
        const parents = git("rev-list", "--parents", "-n", "1", commit).split(" ");
        const message = git("show", "-s", "--format=%B", commit).split("\n");
        const added = git(
          "diff-tree",
          "--no-commit-id",
          "--diff-filter=A",
          "--name-only",
          "-r",
          commit,
          "--",
          path,
        );
        return (
          parents.length === 2 &&
          parents[1] === intent.cause.commit &&
          added === path &&
          message[0] === `Create work item ${intent.workItem}` &&
          message.includes(`Stintwork-Create-Start: ${intent.startId}`)
        );
      });
    } catch {
      return undefined;
    }
  }
  function ticketSelectionStarted(id: string) {
    const log = stintFiles.read(`.stintwork/local/stints/${id}.jsonl`);
    if (log === undefined) throw new Error("Cannot read ticket stint history");
    return log
      .split("\n")
      .filter(Boolean)
      .some((line) => {
        const entry: unknown = JSON.parse(line);
        if (!isStintLogEntry(entry)) throw new Error("Invalid ticket stint history");
        return (
          entry.type === "event" &&
          entry.event.type === "other" &&
          entry.event.kind === "sequence_selection_started"
        );
      });
  }
  async function continueTicketSequence(workItem: string, trackerReady = true) {
    await startingIntents.get(workItem);
    if (
      closing ||
      hasActive(workItem) ||
      hasRestoreHold(root, workItem) ||
      readProjectFiles.missingWorktree?.(workItem)
    )
      return;
    const project = readProjectFiles();
    const indexed = indexStints(project.files);
    if (indexed.warnings.length) return;
    const history = indexed.stints.filter((entry) => entry.workItem === workItem);
    const previous = history[0];
    if (
      outstandingMerge(history, workItem) ||
      previous?.status !== "finished" ||
      previous.ticket === null ||
      !previous.checkpointCommit ||
      !previous.handoff ||
      !previous.events.some(
        (event) => event.type === "other" && event.kind === "sequence_unattended_finish",
      ) ||
      ticketSelectionStarted(previous.id)
    )
      return;
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
    snapshot.warnings.push(...project.warnings);
    const item = snapshot.workItems.find((entry) => entry.slug === workItem);
    if (!item || item.merged || item.stage !== previous.stage) return;
    const worktree = project.worktreePaths.get(workItem);
    if (
      !worktree ||
      execFileSync("git", ["rev-parse", "HEAD"], { cwd: worktree, encoding: "utf8" }).trim() !==
        (previous.ticketMerge?.state === "verified"
          ? previous.ticketMerge.commit
          : previous.checkpointCommit)
    )
      return;
    const prior = readStartIntent(root, workItem);
    if (prior && parallelTicket(prior)) return;
    if (
      prior &&
      (!["started", "superseded"].includes(prior.state) ||
        (prior.cause.stage === previous.stage &&
          prior.cause.ticket === previous.ticket &&
          prior.cause.commit === previous.checkpointCommit))
    )
      return;
    const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, workItem);
    let selection: ReturnType<typeof selectNextTicket>;
    try {
      const current = readStartIntent(root, workItem);
      const stint = readStint(stintFiles, previous.id);
      if (
        hasActive(workItem) ||
        startingIntents.has(workItem) ||
        (current?.startId ?? null) !== (prior?.startId ?? null) ||
        (current?.state ?? null) !== (prior?.state ?? null) ||
        !stint ||
        ticketSelectionStarted(previous.id)
      )
        return;
      const log = join(root, `.stintwork/local/stints/${previous.id}.jsonl`);
      appendStintLog(log, {
        type: "event",
        at: new Date().toISOString(),
        event: { type: "other", kind: "sequence_selection_started", update: {} },
      });
      selection =
        !trackerReady ||
        trackerUnavailable(item, snapshot, true) ||
        !item.tickets.some((ticket) => ticket.number === previous.ticket && ticket.resolved)
          ? { kind: "tracker-unavailable" }
          : selectNextTicket(
              ticketsForDispatch(item, item.stage, snapshot.workflows),
              current?.scope,
            );
      appendStintLog(log, {
        type: "event",
        at: new Date().toISOString(),
        event: { type: "other", kind: "sequence_selection_evaluated", update: { selection } },
      });
    } finally {
      release();
    }
    refresh();
    if (selection.kind !== "ready") return;
    const agent =
      chosenModelAgent(history) ??
      stageAgent(item, item.stage, [...registry.values()], snapshot.workflows);
    if (!agent) return;
    const intent: StartIntent = {
      workItem,
      cause: { stage: item.stage, ticket: previous.ticket, commit: previous.checkpointCommit },
      targetStage: item.stage,
      ticket: selection.ticket,
      ...(prior?.scope ? { scope: prior.scope } : {}),
      agent,
      settings: workItemSettings(
        workItem,
        history,
        indexed.stints,
        agent,
        snapshot.permissionLevel ?? defaultPermissionLevel,
        catalog.entries[agent]?.options,
      ),
      startId: randomUUID(),
      state: "ready",
      attempts: [],
    };
    reserveAndDispatch(intent, intent.state, prior ?? null);
  }
  function recoverUnrecordedReReview(fix: Stint, history: Stint[]) {
    if (
      !checks ||
      hasRestoreHold(root, fix.workItem) ||
      readProjectFiles.missingWorktree?.(fix.workItem) ||
      hasActive(fix.workItem) ||
      fix.kind !== "fix" ||
      fix.status !== "finished" ||
      !fix.error?.startsWith("re-review-unrecorded:") ||
      !fix.checkpointCommit ||
      !fix.handoff ||
      hasUnresolvedHandoff(fix.handoff.unresolved)
    )
      return;
    const previous = readStartIntent(root, fix.workItem);
    if (previous?.state !== "started" || previous.stintId !== fix.id) return;
    const project = readProjectFiles();
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
    const item = snapshot.workItems.find((entry) => entry.slug === fix.workItem);
    if (
      !item ||
      item.stage !== fix.stage ||
      gateStints(item, snapshot.workflows).at(-1)?.id !== fix.id
    )
      return;
    const agent =
      chosenModelAgent(history.filter((entry) => entry.workItem === fix.workItem)) ??
      stageAgent(item, item.stage, [...registry.values()], snapshot.workflows);
    const intent: StartIntent = {
      workItem: fix.workItem,
      cause: { stage: item.stage, commit: fix.checkpointCommit, reReview: { fixStintId: fix.id } },
      targetStage: item.stage,
      agent,
      settings: workItemSettings(
        fix.workItem,
        history.filter((entry) => entry.workItem === fix.workItem),
        history,
        agent,
        snapshot.permissionLevel ?? defaultPermissionLevel,
        catalog.entries[agent]?.options,
      ),
      startId: randomUUID(),
      state: "close-pending",
      attempts: [],
    };
    if (!approvalCurrent(intent)) return;
    const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, fix.workItem);
    try {
      const current = readStartIntent(root, fix.workItem);
      if (
        current?.startId !== previous.startId ||
        current.state !== previous.state ||
        hasActive(fix.workItem)
      )
        return;
      writeStartIntent(root, intent);
    } finally {
      release();
    }
    startReReview(intent);
  }
  // Discovery reserves every unfinished stint synchronously. Cleanup may run
  // concurrently, but no replacement or merge can pass this work item's check.
  async function recoverTicketRounds() {
    const indexed = indexStints(stintFiles);
    const slugs = new Set(
      indexed.stints
        .filter(
          (s) =>
            isTicketWorktree(s.worktree) ||
            s.cause?.ticketResolution ||
            s.ticketScope ||
            s.ticketMerge,
        )
        .map((s) => s.workItem),
    );
    for (const path of stintFiles.list(".stintwork/local/next-start/")) {
      if (!path.endsWith(".json")) continue;
      const slug = path.slice(".stintwork/local/next-start/".length, -5);
      try {
        if (readStartIntent(root, slug)?.scope) slugs.add(slug);
      } catch {
        // The start-intent pass reports unreadable files without dispatching.
      }
    }
    for (const slug of slugs) {
      if (githubWorkItem(slug)) continue;
      if (hasRestoreHold(root, slug)) continue;
      if (readProjectFiles.missingWorktree?.(slug)) continue;
      const peers = [...active.values()].filter((s) => s.workItem === slug);
      const check = Promise.all(peers.map((s) => s.cleanupChecked))
        .then(async () => {
          if (closing) return;
          const project = readProjectFiles();
          const indexed = indexStints(project.files);
          const snapshot = resolveProjectSnapshot(project, undefined, indexed);
          const item = snapshot.workItems.find((entry) => entry.slug === slug);
          const history = indexed.stints.filter((s) => s.workItem === slug);
          const unfinished = history.some(
            (s) =>
              s.ticket &&
              (s.status === "running" || (s.ticketMerge && s.ticketMerge.state !== "verified")),
          );
          if (
            !item ||
            item.merged ||
            !item.stage ||
            snapshot.workflows[item.workflow]?.stages.find((s) => s.id === item.stage)?.column !==
              "implement"
          ) {
            if (unfinished)
              throw new TicketRoundError(
                "implement-stage-changed",
                "The recorded Implement stage is no longer current",
              );
            return;
          }
          const release = claimOwner(slug, true);
          try {
            const path = project.worktreePaths.get(slug);
            if (!path || indexed.warnings.length || trackerUnavailable(item, snapshot, true))
              throw new TicketRoundError(
                "unverifiable-recovery-data",
                "Cannot verify the work item worktree, ticket files or stint logs",
              );
            if (
              new Set(history.map((s) => s.id)).size !== history.length ||
              history.some((s) => s.ticket && readStint(stintFiles, s.id)?.workItem !== slug)
            )
              throw new TicketRoundError(
                "invalid-stint-ids",
                "A ticket stint ID is duplicated or does not match its log",
              );
            if (
              peers.some((s) => s.recoveryBlocked) ||
              history.some(
                (s) =>
                  s.status === "running" &&
                  (!active.has(s.id) || s.stage !== item.stage || !active.get(s.id)?.localTicket),
              )
            )
              throw new TicketRoundError(
                "unconfirmed-stint-ownership",
                "Cannot establish exclusive ownership of every ticket stint",
              );
            const current = new Set(stageHistory(item, snapshot.workflows).map((s) => s.id));
            if (
              history.some(
                (s) =>
                  !current.has(s.id) &&
                  (s.status === "running" || (s.ticketMerge && s.ticketMerge.state !== "verified")),
              )
            )
              throw new TicketRoundError(
                "unfinished-outside-stage",
                "Unfinished ticket outside the current Implement stage",
              );
            const recorded = readStartIntent(root, slug);
            const intent =
              recorded?.stintId &&
              history.some((s) => s.id === recorded.stintId && !current.has(s.id))
                ? undefined
                : recorded;
            if (intent?.scope && (!intent.ticket || !approvalCurrent(intent)))
              throw new TicketRoundError(
                "authorization-stale",
                "The ticket authorization is no longer current",
              );
            const next = await inspectTicketRound(
              root,
              path,
              item,
              history.filter((s) => current.has(s.id)),
              intent?.targetStage === item.stage ? intent : undefined,
            );
            if (next && !closing) await conflicts.recover(next);
          } finally {
            release();
          }
        })
        .catch((error) => {
          blockedRounds.add(slug);
          for (const peer of peers) {
            peer.recoveryBlocked = true;
            // A single-stint cleanup retry cannot clear a failed round check.
            peer.retryRecovery = undefined;
          }
          warn({
            path: `.scratch/${slug}/issues/`,
            ...coreTextFields(
              "message",
              error instanceof TicketRoundError
                ? coreText({
                    code: "server.ticketRecoveryKnown",
                    params: {
                      slug,
                      reason: error.reason,
                      detail: error.message,
                      arg0: error.args[0] ?? "",
                      arg1: error.args[1] ?? "",
                    },
                  })
                : coreText({
                    code: "server.ticketRecoveryBlocked",
                    params: { slug, detail: String(error) },
                  }),
            ),
          });
        })
        .finally(() => recoveringRounds.delete(slug));
      recoveringRounds.set(slug, check);
    }
    await Promise.all(recoveringRounds.values());
  }
  function recoverNextStarts() {
    for (const path of stintFiles.list(".stintwork/local/next-start/")) {
      if (!path.endsWith(".json")) continue;
      const slug = path.slice(".stintwork/local/next-start/".length, -5);
      if (blockedRounds.has(slug) || closing) continue;
      if (hasRestoreHold(root, slug)) continue;
      if (readProjectFiles.missingWorktree?.(slug)) continue;
      try {
        let intent = readStartIntent(root, slug);
        const recordedState = intent?.state;
        if (intent?.state === "close-pending" && intent.cause.create) {
          const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
          let commit: string | undefined;
          try {
            commit = creationCommit(intent);
            if (!commit || !approvalCurrent(intent)) removeStartIntent(root, slug);
          } finally {
            release();
          }
          if (!commit || !approvalCurrent(intent)) continue;
          intent = { ...intent, cause: { ...intent.cause, commit } };
          reserveAndDispatch(transitionStartIntent(intent, { type: "approved" }), "close-pending");
          continue;
        }
        if (intent?.state === "close-pending" && intent.kind === "fix") {
          if (!approvalCurrent(intent)) continue;
          reserveAndDispatch(transitionStartIntent(intent, { type: "approved" }), "close-pending");
          continue;
        }
        if (intent?.state === "close-pending" && intent.cause.reReview) {
          startReReview(intent);
          continue;
        }
        if (!intent || !["ready", "starting", "uncertain"].includes(intent.state)) continue;
        if (intent.state === "starting" || intent.state === "uncertain") {
          const id = intent.attempts.at(-1)?.id;
          const logPath = id && `.stintwork/local/stints/${id}.jsonl`;
          const stat = logPath && lstatSync(join(root, logPath), { throwIfNoEntry: false });
          const raw = logPath && stintFiles.read(logPath);
          if (stat && (!stat.isFile() || stat.isSymbolicLink() || raw === undefined)) {
            if (intent.state === "starting")
              intent = transitionStartIntent(intent, {
                type: "uncertain",
                code: "stint-log-unverifiable",
              });
            writeStartIntent(root, intent);
            continue;
          }
          if (raw && id) {
            const stint = readStint(stintFiles, id);
            if (
              stint &&
              stint.workItem === slug &&
              stint.stage === intent.targetStage &&
              stint.cause?.stage === intent.cause.stage &&
              stint.cause.commit === intent.cause.commit
            ) {
              intent =
                intent.state === "starting"
                  ? transitionStartIntent(intent, { type: "started", stintId: id })
                  : transitionStartIntent(intent, { type: "found", stintId: id });
              writeStartIntent(root, intent);
              continue;
            }
            if (intent.state === "starting")
              intent = transitionStartIntent(intent, {
                type: "uncertain",
                code: "stint-log-unverifiable",
              });
            writeStartIntent(root, intent);
            continue;
          }
          if (intent.state === "starting")
            intent = transitionStartIntent(intent, {
              type: "uncertain",
              code: "attempt-unverified",
            });
          if (!attemptInactive(intent)) {
            writeStartIntent(root, intent);
            continue;
          }
          intent = transitionStartIntent(intent, { type: "inactive" });
        }
        reserveAndDispatch(intent, recordedState);
      } catch (error) {
        warn({ path, message: `Cannot reconcile start intent: ${String(error)}` });
      }
    }
    const indexed = indexStints(readProjectFiles().files);
    if (!indexed.warnings.length) {
      for (const workItem of new Set(indexed.stints.map((stint) => stint.workItem))) {
        if (blockedRounds.has(workItem) || hasRestoreHold(root, workItem)) continue;
        if (readProjectFiles.missingWorktree?.(workItem)) continue;
        fillTicketPlaces(workItem);
        const latest = indexed.stints.find((stint) => stint.workItem === workItem);
        if (latest) {
          try {
            recoverUnrecordedReReview(latest, indexed.stints);
          } catch (error) {
            warn({
              path: ".stintwork/local/stints/",
              message: `Cannot reconcile re-review: ${String(error)}`,
            });
          }
        }
        void continueTicketSequence(workItem).catch((error) =>
          warn({
            path: ".stintwork/local/stints/",
            message: `Cannot reconcile ticket sequence: ${String(error)}`,
          }),
        );
      }
    }
    refresh();
  }
  const readCloseProposals = createMemoryProposalReader(root);
  app.use("/api/work-items/:slug/close-stage", async (context, next) => {
    if (context.req.method !== "POST") return next();
    const scope = { dirty: false, active: true };
    try {
      await approvalRefresh.run(scope, next);
    } finally {
      scope.active = false;
    }
  });
  app.post("/api/work-items/:slug/close-stage", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-close-request" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    const record = (value: unknown): value is Record<string, unknown> =>
      !!value && typeof value === "object" && !Array.isArray(value);
    if (
      !record(body) ||
      !record(body.decisions) ||
      !record(body.previewHashes) ||
      typeof body.unresolvedConfirmed !== "boolean" ||
      (body.confirmedUnresolved !== undefined && typeof body.confirmedUnresolved !== "string") ||
      (body.failedChecksReason !== undefined && typeof body.failedChecksReason !== "string") ||
      (body.acceptRemaining !== undefined &&
        (!record(body.acceptRemaining) ||
          Object.keys(body.acceptRemaining).some(
            (key) => !["findings", "riskyPaths"].includes(key),
          ) ||
          !Array.isArray(body.acceptRemaining.findings) ||
          body.acceptRemaining.findings.some((id) => typeof id !== "string" || !id.trim()) ||
          new Set(body.acceptRemaining.findings).size !== body.acceptRemaining.findings.length ||
          !Array.isArray(body.acceptRemaining.riskyPaths) ||
          body.acceptRemaining.riskyPaths.some(
            (risk) =>
              !record(risk) ||
              Object.keys(risk).some((key) => !["id", "blob"].includes(key)) ||
              typeof risk.id !== "string" ||
              !risk.id.trim() ||
              typeof risk.blob !== "string" ||
              !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(risk.blob),
          ) ||
          new Set(body.acceptRemaining.riskyPaths.map((risk) => JSON.stringify(risk))).size !==
            body.acceptRemaining.riskyPaths.length)) ||
      (body.confirmedUnresolvedItems !== undefined &&
        (!Array.isArray(body.confirmedUnresolvedItems) ||
          body.confirmedUnresolvedItems.some(
            (entry) =>
              !record(entry) ||
              typeof entry.stintId !== "string" ||
              typeof entry.unresolved !== "string",
          ))) ||
      Object.values(body.decisions).some((value) => value !== "accept" && value !== "reject") ||
      Object.values(body.previewHashes).some(
        (value) => typeof value !== "string" || !/^[a-f\d]{64}$/.test(value),
      )
    )
      return context.json({ code: "invalid-close-request" }, 400);
    const slug = context.req.param("slug");
    const closeProject = readProjectFiles();
    const pendingMerge = outstandingMerge(indexStints(closeProject.files).stints, slug);
    if (pendingMerge || conflictState(closeProject.worktreePaths.get(slug)))
      return context.json(
        coreTextWire({
          reason: coreText({ code: pendingMerge ? "gate.ticketEvidence" : "ship.mergeInProgress" }),
        }),
        409,
      );
    if (closingStages.has(slug)) return context.json({ code: "close-in-progress" }, 409);
    closingStages.add(slug);
    const request = (path: string, data?: unknown) =>
      app.request(
        new URL(path, context.req.url),
        data === undefined
          ? undefined
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(data),
            },
      );
    let progress: CloseProgress | undefined;
    let currentStep: CloseStepId = "handoff";
    const save = () => {
      if (!progress) throw new Error("Missing close progress");
      progress.updatedAt = new Date().toISOString();
      writeCloseProgress(root, progress);
    };
    const mark = (id: CloseStepId, status: "pending" | "done" | "failed", error?: string) => {
      if (!progress) throw new Error("Missing close progress");
      const step = progress.steps.find((entry) => entry.id === id);
      if (!step) throw new Error("Missing close step");
      step.status = status;
      if (error) step.error = error;
      else delete step.error;
      currentStep = id;
      save();
      if (status !== "pending") flushApproval();
    };
    const fail = (id: CloseStepId, code: string, extra: Record<string, unknown> = {}) => {
      if (progress && code === "memory-file-conflict" && typeof extra.path === "string")
        progress.errorPath = extra.path;
      mark(id, "failed", code);
      return context.json({ code, progress, ...extra }, 409);
    };
    try {
      let project = readProjectFiles();
      let indexed = indexStints(project.files);
      let snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot, indexed);
      let item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item) return context.json({ code: "work-item-not-found" }, 404);
      progress = readCloseProgress(root, slug);
      if (
        progress &&
        staleCloseProgress(progress, item, snapshot.workflows[item.workflow].stages)
      ) {
        discardCloseProgress(root, slug);
        progress = undefined;
      }
      if (progress && item.stage !== progress.stage) {
        const steps = progress.steps.map((step) => ({ id: step.id, status: "done" as const }));
        discardCloseProgress(root, slug);
        const previous = readStartIntent(root, slug);
        return context.json({
          steps,
          stage: item.stage,
          ...(previous?.cause.stage === progress.stage ? { next: intentResponse(previous) } : {}),
        });
      }
      const previewResponse = await request(
        `/api/work-items/${encodeURIComponent(slug)}/close-stage`,
      );
      if (!previewResponse.ok) return previewResponse;
      const preview = (await previewResponse.json()) as {
        stage: string;
        nextStage: string;
        blockers: string[];
      };
      const enteringImplement =
        snapshot.workflows[item.workflow].stages.find((stage) => stage.id === preview.nextStage)
          ?.column === "implement";
      let requestedScope = body.scope;
      if (enteringImplement && !item.github) {
        if (
          trackerUnavailable(item, { warnings: [...snapshot.warnings, ...project.warnings] }, false)
        )
          return context.json({ code: "tracker-unavailable" }, 409);
        // Freeze even a legacy round request before a handoff can change the tickets.
        if (requestedScope !== undefined) {
          requestedScope = resolveTicketScope(
            requestedScope,
            ticketsForSelection(item, preview.nextStage, snapshot.workflows),
            1,
          );
          if (!requestedScope) return context.json({ code: "invalid-scope" }, 400);
        }
      }
      const requested = body.acceptRemaining as
        | { findings: string[]; riskyPaths: { id: string; blob: string }[] }
        | undefined;
      const remaining = remainingReview;
      const changed = (current: NonNullable<typeof item>) => {
        const open = remaining(current);
        return (
          open.findings.some(({ id }) => !requested?.findings.includes(id)) ||
          open.risks.some(
            (risk) =>
              !requested?.riskyPaths.some(({ id, blob }) => id === risk.path && blob === risk.blob),
          )
        );
      };
      const evidenceGate =
        snapshot.workflows[item.workflow].stages.find((stage) => stage.id === item?.stage)?.gate ===
        "evidence";
      if (requested && evidenceGate) {
        readReviewEvidence?.(project, snapshot, indexed.stints);
        if (changed(item))
          return context.json(
            { code: "review-changed", preview, ...(progress ? { progress } : {}) },
            409,
          );
      }
      const stints = indexed.stints;
      const ids = gateClosingSet(item, snapshot.workflows).stints.map(({ id }) => id);
      const approvalWorktree = project.worktreePaths.get(slug);
      approvalWatcher?.(slug, [
        join(root, ".stintwork/local/close-stage", `${slug}.json`),
        join(root, ".stintwork/local/next-start", `${slug}.json`),
        ...ids.map((id) => join(root, ".stintwork/local/stints", `${id}.jsonl`)),
        ...(approvalWorktree
          ? [
              join(approvalWorktree, ".scratch", slug),
              ...(slug.startsWith("github-") ? [join(approvalWorktree, ".stintwork/github")] : []),
              ...["GLOSSARY.md", "AGENTS.md", "CLAUDE.md", "docs/adr", "docs/agents"].map((path) =>
                join(approvalWorktree, path),
              ),
            ]
          : []),
      ]);
      const savedIds = progress ? (progress.stintIds ?? [progress.stintId]) : ids;
      if (progress && JSON.stringify(ids) !== JSON.stringify(savedIds)) {
        if (!ids.length) {
          discardCloseProgress(root, slug);
          const fresh = await (
            await request(`/api/work-items/${encodeURIComponent(slug)}/close-stage`)
          ).json();
          return context.json(
            {
              code: "stints-changed",
              action: "Review the refreshed preview and confirm again.",
              preview: fresh,
            },
            409,
          );
        }
        progress.stintIds = ids;
        progress.stintId = ids.at(-1) ?? progress.stintId;
        progress.previewHashes = {};
        progress.decisions = {};
        progress.unresolvedConfirmed = false;
        delete progress.errorPath;
        progress.steps = progress.steps.map((step) =>
          step.id === "memory" || step.id === "approval"
            ? { id: step.id, status: "pending" }
            : step,
        );
        save();
        const fresh = await (
          await request(`/api/work-items/${encodeURIComponent(slug)}/close-stage`)
        ).json();
        return context.json(
          {
            code: "stints-changed",
            action: "Review the refreshed preview and confirm again.",
            progress,
            preview: fresh,
          },
          409,
        );
      }
      let selected = savedIds
        .map((id) => stints.find((entry) => entry.id === id))
        .filter((entry): entry is Stint => !!entry);
      const source = implementTicketGate(item, snapshot.workflows)?.source;
      const latestResult = () =>
        selected.find((entry) => entry.id === source?.id) ?? selected.at(-1);
      let stint = selected.find((entry) => entry.status === "running") ?? latestResult();
      if (!stint) return context.json({ code: "no-stage-stint" }, 409);
      const inFinish =
        stint.status === "running" && (stint.finishing || activeFor(slug)?.finishing);
      const blocker =
        ["permission-pending", "question-pending", "reply-queued", "agent-working"].find(
          (code) => preview.blockers.includes(code) && !(code === "agent-working" && inFinish),
        ) ??
        preview.blockers.find(
          (code) =>
            !["agent-working", "stint-not-ended", "checkpoint-missing", "handoff-missing"].includes(
              code,
            ),
        );
      if (blocker) return context.json({ code: blocker, ...(progress ? { progress } : {}) }, 409);
      if (!["running", "finished", "stopped", "failed"].includes(stint.status))
        return context.json({ code: "stint-not-ended", ...(progress ? { progress } : {}) }, 409);
      const latestBeforeFinish = latestResult();
      if (
        latestBeforeFinish &&
        latestBeforeFinish !== stint &&
        !["finished", "stopped"].includes(latestBeforeFinish.status)
      )
        return context.json({ code: "stint-not-ended", ...(progress ? { progress } : {}) }, 409);
      const now = new Date().toISOString();
      progress ??= {
        workItem: slug,
        stage: preview.stage,
        stintId: stint.id,
        stintIds: ids,
        previewHashes: {},
        decisions: {},
        unresolvedConfirmed: false,
        steps: (["handoff", "checkpoint", "memory", "approval"] as const).map((id) => ({
          id,
          status: "pending",
        })),
        startedAt: now,
        updatedAt: now,
      };
      progress.previewHashes = { ...progress.previewHashes, ...body.previewHashes } as Record<
        string,
        string
      >;
      progress.decisions = { ...progress.decisions, ...body.decisions } as Record<
        string,
        "accept" | "reject"
      >;
      save();
      flushApproval();
      await yieldImmediate();
      if (progress.steps.find((step) => step.id === "handoff")?.status !== "done")
        mark("handoff", "pending");
      if (progress.steps.find((step) => step.id === "checkpoint")?.status !== "done")
        mark("checkpoint", "pending");
      if (stint.status === "running") {
        const running = activeFor(slug);
        const completion = running?.completion;
        if (!completion) return fail("handoff", inFinish ? "finish-in-progress" : "agent-working");
        if (running?.cleanupReason) {
          try {
            if (!running.retryCleanup)
              return fail("handoff", "cleanup-blocked", { cleanupReason: running.cleanupReason });
            await running.retryCleanup();
          } catch (error) {
            running.cleanupReason = errorText(error).text;
            return fail("handoff", "cleanup-blocked", { cleanupReason: running.cleanupReason });
          }
        }
        if (!inFinish) {
          const finished = await request(`/api/stints/${encodeURIComponent(stint.id)}/finish`, {});
          if (!finished.ok) return fail("handoff", "finish-failed");
        }
        await completion;
        if (running?.cleanupReason)
          return fail("handoff", "cleanup-blocked", { cleanupReason: running.cleanupReason });
        project = readProjectFiles();
        indexed = indexStints(project.files);
        const finishedStints = indexed.stints;
        stint = finishedStints.find((entry) => entry.id === progress?.stintId);
        selected = savedIds
          .map((id) => finishedStints.find((entry) => entry.id === id))
          .filter((entry): entry is Stint => !!entry);
      }
      if (!stint || stint.status === "running") return fail("handoff", "finish-in-progress");
      const latest = latestResult();
      if (!stint.handoff || !latest?.handoff) return fail("handoff", "handoff-missing");
      if (progress.steps.find((step) => step.id === "handoff")?.status !== "done")
        mark("handoff", "done");
      await yieldImmediate();
      if (!stint.checkpointCommit || !latest.checkpointCommit)
        return fail("checkpoint", "no-checkpoint", {
          reason:
            "The stint ended without a checkpoint. Use the available end-without-approving or recovery actions.",
        });
      if (progress.steps.find((step) => step.id === "checkpoint")?.status !== "done")
        mark("checkpoint", "done");
      await yieldImmediate();
      snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot, indexed);
      await yieldImmediate();
      item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item) return fail("approval", "work-item-not-found");
      const closing = gateClosingSet(
        item,
        snapshot.workflows,
        selected,
        project.worktreePaths.get(slug),
      );
      const { unresolvedItems, proposals, groups } = closing;
      const unresolved = unresolvedItems.length === 1 ? unresolvedItems[0].unresolved : undefined;
      const confirmedItems = body.confirmedUnresolvedItems;
      progress.unresolvedConfirmed =
        unresolvedItems.length > 0 &&
        body.unresolvedConfirmed &&
        (confirmsUnresolvedItems(unresolvedItems, confirmedItems) ||
          (!source && unresolvedItems.length === 1 && body.confirmedUnresolved === unresolved));
      save();
      if (unresolvedItems.length && !progress.unresolvedConfirmed)
        return context.json(
          { code: "unresolved-unconfirmed", unresolved, unresolvedItems, progress },
          409,
        );
      const worktree = project.worktreePaths.get(slug);
      if (!worktree) return fail("memory", "worktree-unavailable");
      delete progress.errorPath;
      if (progress.steps.find((step) => step.id === "memory")?.status !== "done")
        mark("memory", "pending");
      for (const group of groups.filter((entry) =>
        entry.proposals.some((proposal) => !proposal.decided),
      )) {
        if (progress.previewHashes[group.path] !== group.hash)
          return fail("memory", "proposals-changed", { path: group.path, proposals, groups });
        if (
          group.proposals.length > 1 &&
          progress.decisions[group.path] === "reject" &&
          memoryGroupConflict(worktree, item, selected, group)
        )
          return fail("memory", "memory-file-conflict", { path: group.path });
      }
      readCloseProposals(project.files, snapshot, source ? selected : indexed.stints);
      await yieldImmediate();
      item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item || item.memoryProposalError) return fail("memory", "proposals-unavailable");
      const memoryDecisions: { id: string; status: "accepted" | "rejected"; reason: string }[] = [];
      const memoryRejections: { path: string; baseCommit: string }[] = [];
      for (const group of groups) {
        const undecided = group.proposals.filter((proposal) => !proposal.decided);
        if (!undecided.length) continue;
        const status = progress.decisions[group.path] === "reject" ? "rejected" : "accepted";
        for (const proposal of undecided) {
          const id = `memory-proposal:${JSON.stringify([proposal.stintId, proposal.path])}`;
          if (!item.memoryProposals?.some((entry) => entry.id === id))
            return fail("memory", "proposals-unavailable");
          memoryDecisions.push({ id, status, reason: "" });
        }
        if (status === "rejected") {
          const first = selected.find((entry) => entry.id === group.proposals[0].stintId);
          if (!first) return fail("memory", "proposals-unavailable");
          memoryRejections.push({ path: group.path, baseCommit: memoryBase(first) });
        }
      }
      if (memoryDecisions.length) {
        if (item.activeStint || hasActive(slug) || workflowWrites.has(slug))
          return fail("memory", "memory-failed");
        workflowWrites.add(slug);
        try {
          await decideMemoryProposals(worktree, slug, memoryDecisions, memoryRejections);
        } catch {
          return fail("memory", "memory-failed");
        } finally {
          workflowWrites.delete(slug);
        }
      }
      if (progress.steps.find((step) => step.id === "memory")?.status !== "done")
        mark("memory", "done");
      await yieldImmediate();
      mark("approval", "pending");
      let pendingIntent = readStartIntent(root, slug);
      if (
        pendingIntent &&
        (pendingIntent.state === "starting" || pendingIntent.state === "uncertain") &&
        !startingIntents.has(slug)
      ) {
        const id = pendingIntent.attempts.at(-1)?.id;
        const log = id ? readStint(stintFiles, id) : undefined;
        if (
          id &&
          log &&
          log.workItem === slug &&
          log.stage === pendingIntent.targetStage &&
          log.cause?.stage === pendingIntent.cause.stage &&
          log.cause.commit === pendingIntent.cause.commit
        ) {
          pendingIntent =
            pendingIntent.state === "starting"
              ? transitionStartIntent(pendingIntent, { type: "started", stintId: id })
              : transitionStartIntent(pendingIntent, { type: "found", stintId: id });
          writeStartIntent(root, pendingIntent);
        } else if (!log && attemptInactive(pendingIntent)) {
          if (pendingIntent.state === "starting")
            pendingIntent = transitionStartIntent(pendingIntent, {
              type: "uncertain",
              code: "attempt-unverified",
            });
          pendingIntent = transitionStartIntent(pendingIntent, { type: "inactive" });
          pendingIntent = transitionStartIntent(pendingIntent, {
            type: "failed",
            code: "attempt-inactive",
          });
          writeStartIntent(root, pendingIntent);
        }
      }
      if (
        pendingIntent &&
        (pendingIntent.state === "starting" || pendingIntent.state === "uncertain")
      )
        return fail("approval", "next-start-unresolved");
      project = readProjectFiles();
      snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
      await yieldImmediate();
      item = snapshot.workItems.find((entry) => entry.slug === slug);
      if (!item) return fail("approval", "work-item-not-found");
      if (
        item.stage !== progress.stage ||
        (item.stages[progress.stage]?.approved &&
          approvalReopenState(
            item.stages,
            snapshot.workflows[item.workflow].stages,
            progress.stage,
          ) === "current")
      ) {
        mark("approval", "done");
        return context.json({ steps: progress.steps, stage: item.stage });
      }
      if (requested && evidenceGate) {
        readReviewEvidence?.(project, snapshot);
        if (changed(item)) {
          const fresh = await (
            await request(`/api/work-items/${encodeURIComponent(slug)}/close-stage`)
          ).json();
          return context.json({ code: "review-changed", preview: fresh, progress }, 409);
        }
        const open = remaining(item);
        const failedChecksEligible = failedChecksForApproval(item).length > 0;
        const otherBlockers = gateReadiness(item, snapshot.workflows).conditions.some(
          ({ id, ready }) =>
            !ready &&
            id !== "findings" &&
            id !== "risky-paths" &&
            id !== "memory" &&
            !(
              id === "checks" &&
              typeof body.failedChecksReason === "string" &&
              body.failedChecksReason.trim() &&
              failedChecksEligible
            ),
        );
        if (!otherBlockers && (open.findings.length || open.risks.length)) {
          if (workflowWrites.has(slug)) return fail("approval", "review-decision-failed");
          const by = reviewDecisionAuthor(worktree);
          const at = new Date().toISOString();
          const reason = APPROVE_REVIEW_REASON;
          const decisions = [
            ...open.findings.map(({ id }) =>
              buildReviewDecision({ id, kind: "finding", status: "accepted", reason }, by, at),
            ),
            ...open.risks.map(({ path, blob }) =>
              buildReviewDecision(
                { id: path, blob, kind: "risky-path", status: "accepted", reason },
                by,
                at,
              ),
            ),
          ];
          workflowWrites.add(slug);
          try {
            await saveWorkItemReview(worktree, slug, decisions);
            refresh();
          } catch {
            return fail("approval", "review-decision-failed");
          } finally {
            workflowWrites.delete(slug);
          }
          project = readProjectFiles();
          snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
          item = snapshot.workItems.find((entry) => entry.slug === slug);
          if (!item) return fail("approval", "work-item-not-found");
        }
      }
      const githubNumber = /^github-(\d+)$/.exec(slug)?.[1];
      const gatePath = githubNumber
        ? `/api/github/items/${githubNumber}/gates/approve`
        : `/api/work-items/${encodeURIComponent(slug)}/gates/${encodeURIComponent(progress.stage)}/approve`;
      const gateBody = githubNumber
        ? {
            stage: progress.stage,
            reviewedDigest: item.github?.reviewDigest,
            reviewedHead: (
              await promisify(execFile)("git", ["rev-parse", "HEAD"], {
                cwd: worktree,
                encoding: "utf8",
              })
            ).stdout.trim(),
            confirmUnresolved: progress.unresolvedConfirmed,
            ...(body.failedChecksReason === undefined
              ? {}
              : { failedChecksReason: body.failedChecksReason }),
          }
        : {
            confirmUnresolved: progress.unresolvedConfirmed,
            ...(source ? { confirmedUnresolvedItems: confirmedItems } : {}),
            ...(body.failedChecksReason === undefined
              ? {}
              : { failedChecksReason: body.failedChecksReason }),
          };
      if (
        enteringImplement &&
        !item.github &&
        trackerUnavailable(item, { warnings: [...snapshot.warnings, ...project.warnings] }, false)
      )
        return context.json({ code: "tracker-unavailable" }, 409);
      const scope =
        enteringImplement && (item.tickets.length || requestedScope !== undefined)
          ? resolveTicketScope(
              requestedScope,
              ticketsForSelection(item, preview.nextStage, snapshot.workflows),
              1,
            )
          : undefined;
      if (scope === null) return context.json({ code: "invalid-scope" }, 400);
      const approved = await request(gatePath, gateBody);
      if (!approved.ok) {
        const refusal = (await approved.json().catch(() => ({}))) as {
          conditions?: unknown;
          reason?: unknown;
          code?: string;
        };
        return fail("approval", refusal.code ?? "approval-failed", {
          ...(refusal.conditions ? { conditions: refusal.conditions } : {}),
          ...(refusal.reason ? { reason: refusal.reason } : {}),
        });
      }
      const result = (await approved.json()) as {
        stage: string;
        approval?: string;
        record?: { commit: string };
      };
      if (result.approval === "stale") return fail("approval", "approval-stale");
      if (githubNumber && result.approval !== "current")
        return fail("approval", "approval-unverified");
      mark("approval", "done");
      await yieldImmediate();
      const choice = nextStageChoice(
        item,
        snapshot.workflows,
        [...registry.values()],
        indexStints(readProjectFiles().files).stints.filter((entry) => entry.workItem === slug),
        [...snapshot.warnings, ...project.warnings],
        scope,
      );
      const target = snapshot.workflows[item.workflow].stages.find(
        (stage) => stage.id === choice?.stage,
      );
      if (!choice?.willStart || !target || !choice.agent) {
        return context.json({
          steps: progress.steps,
          stage: preview.nextStage,
          next: {
            state: "not-started",
            stage: preview.nextStage,
            reason: choice?.reason ?? "no-skill",
          },
        });
      }
      const commit =
        result.record?.commit ?? ("reviewedHead" in gateBody ? gateBody.reviewedHead : undefined);
      if (!commit) throw new Error("Approval did not return its commit");
      const prior = readStartIntent(root, slug);
      if (
        prior &&
        ((prior.cause.stage === progress.stage && prior.cause.commit === commit) ||
          prior.state === "starting" ||
          prior.state === "uncertain")
      ) {
        return context.json({
          steps: progress.steps,
          stage: preview.nextStage,
          next: intentResponse(prior),
        });
      }
      const history = indexStints(readProjectFiles().files).stints;
      const agent = choice.agent;
      const settings = workItemSettings(
        slug,
        history.filter((stint) => stint.workItem === slug),
        history,
        agent,
        snapshot.permissionLevel ?? defaultPermissionLevel,
        catalog.entries[agent]?.options,
      );
      let intent: StartIntent = {
        workItem: slug,
        cause: { stage: progress.stage, commit },
        targetStage: target.id,
        ...(choice.ticket === undefined ? {} : { ticket: choice.ticket }),
        ...(scope ? { scope, ...ticketBaseline(item, target.id, snapshot.workflows) } : {}),
        agent,
        settings,
        startId: randomUUID(),
        state: "ready",
        attempts: [],
      };
      writeStartIntent(root, intent);
      intent = transitionStartIntent(intent, { type: "reserve", attemptId: intent.startId });
      writeStartIntent(root, intent);
      refresh();
      await yieldImmediate();
      dispatchStart(intent);
      return context.json({
        steps: progress.steps,
        stage: preview.nextStage,
        next: intentResponse(intent),
      });
    } catch (error) {
      if (progress) {
        try {
          return fail(currentStep, "close-failed", { reason: String(error) });
        } catch {
          /* The progress write itself failed. */
        }
      }
      return context.json(
        { code: "close-failed", reason: String(error), ...(progress ? { progress } : {}) },
        409,
      );
    } finally {
      closingStages.delete(slug);
      approvalWatcher?.(slug);
      const scope = approvalRefresh.getStore();
      if (scope) scope.active = false;
      if (progress || scope?.dirty) flushApproval();
    }
  });

  const confirmedSources = new Set<string>();
  const workflowWrites = new Set<string>();
  const addWrite = workflowWrites.add.bind(workflowWrites);
  const deleteWrite = workflowWrites.delete.bind(workflowWrites);
  workflowWrites.add = (slug) => {
    const added = addWrite(slug);
    refresh();
    return added;
  };
  workflowWrites.delete = (slug) => {
    const deleted = deleteWrite(slug);
    if (deleted) refresh();
    return deleted;
  };
  addStageAgentRoute(
    app,
    readProjectFiles,
    root,
    registry,
    refresh,
    (slug) => hasActive(slug),
    workflowWrites,
    githubSource?.getSnapshot,
    githubSource?.getGithub,
  );
  addGateRoutes(
    app,
    readProjectFiles,
    root,
    refresh,
    (slug) => hasActive(slug) || isChecking(slug) || startingIntents.has(slug),
    workflowWrites,
    readReviewEvidence,
    githubSource?.getSnapshot,
  );
  const prepareFix = ({
    slug,
    stage,
    implementation,
    commit,
    noteId,
    findingIds,
    mergeConflicts,
  }: {
    slug: string;
    stage: string;
    implementation: string;
    commit: string;
    noteId: string;
    findingIds: string[];
    mergeConflicts?: { mainBranch: string; mainCommit: string; paths: string[] };
  }) => {
    const project = readProjectFiles();
    const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
    const item = snapshot.workItems.find((entry) => entry.slug === slug);
    if (!item || (!mergeConflicts && item.stage !== stage)) throw new Error("Review stage changed");
    const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
    try {
      const prior = readStartIntent(root, slug);
      if (
        prior &&
        (["ready", "starting", "uncertain"].includes(prior.state) ||
          (prior.state === "close-pending" && approvalCurrent(prior)))
      )
        throw new Error("Start already pending");
      const indexed = indexStints(project.files);
      if (indexed.warnings.length) throw new Error("Stint history unavailable");
      const history = indexed.stints;
      const agent =
        chosenModelAgent(history.filter((entry) => entry.workItem === slug)) ??
        stageAgent(item, implementation, [...registry.values()], snapshot.workflows);
      const intent: StartIntent = {
        workItem: slug,
        cause: { stage, commit, reviewNote: noteId, ...(mergeConflicts ? { mergeConflicts } : {}) },
        targetStage: stage,
        kind: "fix",
        findingIds,
        agent,
        settings: workItemSettings(
          slug,
          history.filter((stint) => stint.workItem === slug),
          history,
          agent,
          snapshot.permissionLevel ?? defaultPermissionLevel,
          catalog.entries[agent]?.options,
        ),
        startId: randomUUID(),
        state: "close-pending",
        attempts: [],
      };
      writeStartIntent(root, intent);
      return (committed: boolean) => {
        if (!committed) {
          if (prior) writeStartIntent(root, prior);
          else removeStartIntent(root, slug);
          release();
          return;
        }
        release();
        const ready = transitionStartIntent(intent, { type: "approved" });
        reserveAndDispatch(ready, "close-pending");
      };
    } catch (error) {
      release();
      throw error;
    }
  };
  for (const action of ["continue", "discard"] as const) {
    app.post(`/api/work-items/:slug/conflict-merge/${action}`, async (context) => {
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
        return context.json({ code: "invalid-request" }, 400);
      try {
        const slug = context.req.param("slug");
        return await withRepoLock(root, async () => {
          const project = readProjectFiles();
          const worktree = project.worktreePaths.get(slug);
          const merge = conflictState(worktree);
          if (!merge || !worktree) return context.json({ code: "merge-not-in-progress" }, 409);
          const indexed = indexStints(project.files);
          if (
            hasActive(slug) ||
            startingIntents.has(slug) ||
            indexed.stints.some((stint) => stint.workItem === slug && stint.status === "running")
          )
            return context.json({ code: "stint-active" }, 409);
          if (action === "discard") {
            await discardConflictMerge(worktree, merge.mainCommit);
            removeStartIntent(root, slug);
            refresh();
            return context.json({ state: "discarded" });
          }
          const mergeStints = indexed.stints
            .filter(
              (stint) =>
                stint.workItem === slug &&
                stint.cause?.mergeConflicts?.mainCommit === merge.mainCommit,
            )
            .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
          const latest = mergeStints.at(-1);
          const cause = latest?.cause;
          const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
          const item = snapshot.workItems.find((entry) => entry.slug === slug);
          if (
            !latest ||
            !cause?.mergeConflicts ||
            !cause.reviewNote ||
            !item?.stage ||
            item.stage !== latest.stage
          )
            return context.json({ code: "merge-cause-unavailable" }, 409);
          const dispatch = prepareFix({
            slug,
            stage: item.stage,
            implementation: item.stage,
            commit: cause.commit,
            noteId: cause.reviewNote,
            findingIds: [],
            mergeConflicts: {
              ...cause.mergeConflicts,
              paths: merge.unresolved.length
                ? merge.unresolved
                : (mergeStints.find((stint) => stint.cause?.reviewNote === cause.reviewNote)?.cause
                    ?.mergeConflicts?.paths ?? cause.mergeConflicts.paths),
            },
          });
          dispatch(true);
          refresh();
          return context.json({ state: "starting", stage: item.stage });
        });
      } catch (error) {
        return context.json(coreTextWire({ reason: errorText(error) }), 409);
      }
    });
  }
  addFindingDecisionRoutes(
    app,
    root,
    readProjectFiles,
    refresh,
    (slug) => hasActive(slug),
    workflowWrites,
    isChecking,
    readReviewEvidence,
    githubSource?.getSnapshot,
    githubSource?.getGithub,
    prepareFix,
  );

  addMemoryProposalRoutes(
    app,
    root,
    readProjectFiles,
    refresh,
    (slug) => hasActive(slug),
    workflowWrites,
    githubSource?.getSnapshot,
  );
  const permissions = addStintPermissionRoute(app);
  type QuestionResponse =
    | { action: "accept"; content: Record<string, string | number | boolean | string[]> }
    | { action: "decline" | "cancel" };
  const questions = new Map<
    string,
    Map<
      string,
      {
        resolve: (response: QuestionResponse) => void;
        schema: Record<string, unknown>;
        response?: QuestionResponse;
        completion: Promise<void>;
        complete: () => void;
        fail: (error: unknown) => void;
      }
    >
  >();
  function clearQuestions(stintId?: string) {
    for (const [id, pending] of questions) {
      if (stintId !== undefined && stintId !== id) continue;
      for (const item of pending.values())
        if (!item.response) {
          item.response = { action: "cancel" };
          item.resolve(item.response);
        }
    }
  }
  app.post("/api/stints/:stintId/questions/:requestId", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-question-answer" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return context.json({ code: "invalid-question-answer" }, 400);
    const stintId = context.req.param("stintId");
    const requestId = context.req.param("requestId");
    if (
      ("stintId" in body && body.stintId !== stintId) ||
      ("requestId" in body && body.requestId !== requestId)
    )
      return context.json({ code: "invalid-question-answer" }, 400);
    const item = questions.get(stintId)?.get(requestId);
    if (!item) {
      const stint = readStint(stintFiles, stintId);
      const recorded = [...(stint?.events ?? [])]
        .reverse()
        .find((entry) => entry.type === "question_answer" && entry.requestId === requestId);
      if (recorded?.type === "question_answer")
        return recorded.outcome === "expired"
          ? context.json({ code: "question-expired" }, 409)
          : context.json({ requestId, outcome: recorded.outcome, answers: recorded.answers });
      return context.json(
        {
          code: stint?.events.some(
            (entry) => entry.type === "question_request" && entry.requestId === requestId,
          )
            ? "question-expired"
            : "question-not-pending",
        },
        409,
      );
    }
    if (item.response?.action === "cancel")
      return context.json({ code: "question-not-pending" }, 409);
    if (!item.response) {
      const data = body as Record<string, unknown>;
      if (data.decline === true) item.response = { action: "decline" };
      else {
        const content = questionContent(item.schema, data.answers);
        if (!content) return context.json({ code: "invalid-question-answer" }, 400);
        item.response = { action: "accept", content };
      }
      item.resolve(item.response);
    }
    try {
      await item.completion;
    } catch {
      return context.json({ code: "question-delivery-failed" }, 503);
    }
    return context.json({
      requestId,
      outcome: item.response.action,
      answers: item.response.action === "accept" ? item.response.content : {},
    });
  });
  addMarkShippedRoute(
    app,
    root,
    readProjectFiles,
    refresh,
    (slug) => hasActive(slug),
    workflowWrites,
    githubSource?.getSnapshot,
  );
  addShipRoutes(
    app,
    root,
    readProjectFiles,
    refresh,
    (slug) => hasActive(slug),
    workflowWrites,
    isChecking,
    readReviewEvidence,
    githubSource,
    prepareFix,
  );
  let closing = false;
  async function runStint(
    started: Extract<StintLogEntry, { type: "started" }>,
    state: ActiveStint,
    agent: RegisteredAgent | undefined,
    evidence: boolean,
    sequence: number,
    {
      preparedAgent,
      selected,
      beforeLaunch,
      send = () => {},
      recovery,
      fallbackReason,
      logPath,
      savedPermissions = [],
    }: {
      preparedAgent?: PreparedAgent;
      selected?: AgentSelection | PreparedAgent;
      beforeLaunch?: (append: (entry: StintLogEntry) => void) => Promise<string | void>;
      send?: (message: unknown) => void;
      recovery?: Stint["recovery"];
      fallbackReason?: string;
      logPath?: string;
      savedPermissions?: Extract<Stint["events"][number], { type: "permission_request" }>[];
    } = {},
  ) {
    const { id, worktree, brief, baseCommit, agent: agentId, workItem, ticket } = started.stint;
    const reReviewFixId = started.stint.cause?.reReview?.fixStintId;
    const reReviewIds = reReviewFixId
      ? readStint(stintFiles, reReviewFixId)?.findingIds
      : undefined;
    const resolution = started.stint.cause?.ticketResolution;
    let mergeEvidence: Awaited<ReturnType<typeof prepareTicketResolution>> | undefined;
    const isolatedTicket = ticket !== null && isTicketWorktree(worktree);
    const path = logPath ?? join(root, ".stintwork/local/stints", `${id}.jsonl`);
    function append(entry: StintLogEntry) {
      if (entry.type === "recovery" && !isStintLogEntry(entry))
        throw new Error("Invalid stint recovery entry; work cannot continue.");
      appendStintLog(path, entry);
      broadcast({
        type: "stint",
        stintId: id,
        workItem,
        sequence: ++sequence,
        entry,
      });
    }
    function recordRecovery(data: StintRecoveryData) {
      append({ type: "recovery", version: 1, at: new Date().toISOString(), ...data });
    }
    state.appendConversation = (event) => {
      append({ type: "event", at: new Date().toISOString(), event });
    };
    state.recordStop = () => {
      if (state.stopRecorded) return;
      recordRecovery({ kind: "stop_requested" });
      state.stopRecorded = true;
    };
    state.recordInterrupt = (kind) => {
      if (kind === "landed") append({ type: "interrupted", at: new Date().toISOString() });
      else
        recordRecovery({ kind: kind === "requested" ? "interrupt_requested" : "interrupt_failed" });
      refresh();
    };
    if (state.stopRequested) state.recordStop();
    if (selected && !recovery) {
      const event = selected;
      const messages = [
        coreText({
          code: event.source === "installed" ? "agent.source.installed" : "agent.source.bundled",
        }),
        coreText({ code: `agent.reason.${event.reason}` }),
        coreText({
          code: "agent.executableDetails",
          params: {
            path: event.executable?.path ?? "",
            version: event.executable?.version ?? "",
            adapter: event.adapterVersion ?? "",
          },
        }),
      ];
      for (const [index, text] of messages.entries())
        append({
          type: "event",
          at: new Date().toISOString(),
          event: {
            type: "message",
            id: `agent-preparation-${sequence}-${index}`,
            ...coreTextFields("text", text),
          },
        });
    }
    function collectedOutput({
      handoff,
      findings,
      reReviewFindings,
      findingsError,
      findingsRawReply,
      findingsFirstRawReply,
    }: Partial<AgentStintResult>) {
      return {
        ...(handoff === undefined
          ? {}
          : { handoff: handoff ? { ...handoff, stint: id, agent: agentId } : null }),
        ...(evidence &&
        (findings !== undefined || reReviewFindings !== undefined || findingsError !== undefined)
          ? {
              findings: {
                commit: baseCommit,
                findings:
                  (reReviewFindings?.findings ?? findings)?.map((finding, index) => ({
                    ...finding,
                    id: `${id}:${index + 1}`,
                  })) ?? null,
                ...(reReviewFindings?.earlier ? { earlier: reReviewFindings.earlier } : {}),
                ...(findings == null && reReviewFindings == null
                  ? {
                      error:
                        findingsError === "stint.findingsRepairFailed" ||
                        findingsFirstRawReply !== undefined
                          ? "stint.findingsRepairFailed"
                          : "stint.findingsIncomplete",
                      ...(findingsError && !findingsError.startsWith("stint.findings")
                        ? { errorDetail: findingsError }
                        : {}),
                    }
                  : {}),
                ...(findingsRawReply === undefined ? {} : { rawReply: findingsRawReply }),
                ...(findingsFirstRawReply === undefined
                  ? {}
                  : { firstRawReply: findingsFirstRawReply }),
              },
            }
          : {}),
      };
    }
    async function prepareResolution() {
      if (!resolution) return;
      const source = readStint(stintFiles, resolution.stintId);
      const merge = source?.ticketMerge;
      if (
        source?.workItem !== workItem ||
        source.ticket !== ticket ||
        merge?.state !== "blocked" ||
        merge.before !== baseCommit ||
        merge.conflict?.tip !== resolution.tip ||
        !merge.conflict.indexDigest ||
        merge.conflict.resolution?.state !== "running" ||
        merge.conflict.resolution.id !== id
      )
        throw new CoreTextError({ code: "brief.retryChanged" });
      mergeEvidence = await prepareTicketResolution(
        worktree.path,
        worktree.branch,
        baseCommit,
        resolution.tip,
        merge.paths,
        merge.conflict.indexDigest,
      );
      // A resolution may have already edited an unmerged file before suspension.
      // Compare against its original contents, not the edits found on restart.
      if (recovery) {
        const saved = readStint(stintFiles, id)?.events.find(
          (event) => event.type === "other" && event.kind === "ticket_resolution_started",
        );
        if (saved?.type === "other") {
          for (const path of merge.paths) {
            const digest = saved.update[path];
            if (digest !== null && (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)))
              throw new Error("Cannot verify the original conflict files");
            mergeEvidence.files[path] = digest;
          }
        }
      } else
        append({
          type: "event",
          at: new Date().toISOString(),
          event: { type: "other", kind: "ticket_resolution_started", update: mergeEvidence.files },
        });
      state.setupCancellation?.signal.throwIfAborted();
    }
    function completionOutcome(stopReason = "unknown"): {
      status: Exclude<Stint["status"], "running" | "preparation-failed">;
      error?: CoreText;
    } {
      const stopped = state.stopRequested || !!recovery?.stopRequestedAt;
      const successful = stopReason === "end_turn" || stopReason === "cancelled";
      return {
        status: stopped
          ? "stopped"
          : (savedProgress.status ??
            (state.interrupting || (closing && savedProgress.phase !== "finalization")
              ? "interrupted"
              : successful
                ? "finished"
                : "failed")),
        ...(!stopped && !successful
          ? { error: coreText({ code: "stint.stopReason", params: { reason: stopReason } }) }
          : {}),
      };
    }
    let workStarted = false;
    let unattendedFinish = false;
    let interruptedTurn = recovery ? !!readStint(stintFiles, id)?.turnStopped : false;
    async function end(
      status: "finished" | "stopped" | "failed" | "interrupted",
      details: {
        stopReason?: string;
        error?: CoreText;
        handoff?: BriefHandoff | null;
        handoffError?: CoreText;
        findings?: ReviewFindings;
      } = {},
    ) {
      state.ending = true;
      const endingStint = readStint(stintFiles, id);
      if (endingStint) {
        const pending = stintSettings(
          endingStint.events,
          endingStint.brief.permissionLevel ?? "edit-freely",
        ).pending;
        for (const [setting, value] of Object.entries(pending)) {
          state.appendConversation?.({
            type: "other",
            kind: "settings_carried",
            update: { setting, value },
          });
        }
      }
      for (const reply of state.queue?.splice(0) ?? [])
        state.appendConversation?.({
          type: "reply_delivery",
          id: reply.id,
          delivery: "undelivered",
        });
      clearSetupTimer();
      details.handoff ??= savedProgress.handoff;
      details.handoffError ??= savedProgress.handoffError
        ? { text: savedProgress.handoffError }
        : undefined;
      details.findings ??= savedProgress.findings;
      // This boundary also covers setup/transport failure without a completed work turn.
      try {
        if (attempt)
          recordRecovery({
            kind: "phase",
            attemptId: attempt.id,
            progress: {
              phase: "finalization",
              status,
              ...(details.error ? coreTextFields("error", details.error) : {}),
              ...(details.stopReason && details.stopReason !== savedProgress.stopReason
                ? { stopReason: details.stopReason }
                : {}),
            },
          });
      } catch (error) {
        // Recovery metadata must never prevent ADR 0004's genuine-ending checkpoint.
        if (!fallback) status = "failed";
        details.error = {
          text: [details.error?.text, `Could not record finalization: ${errorText(error).text}`]
            .filter(Boolean)
            .join("\n"),
        };
        console.error("Could not record stint finalization; checkpointing changes:", id, error);
      }
      const preparationFailed =
        status !== "finished" &&
        !recovery &&
        !closing &&
        !workStarted &&
        (!state.startReady || !!attempt);
      clearQuestions(id);
      permissions.clear(id);
      let checkpointCommit: string | undefined;
      let checkpointWarnings: CheckpointWarning[] = [];
      let verifiedWorktree = !recovery;
      try {
        if (recovery) {
          verifyRecoveryWorktree(
            started.stint,
            state.stopRequested ||
              !!recovery.stopRequestedAt ||
              recovery.progress?.phase === "finalization",
          );
          ensureLocalIgnore(worktree.path);
        }
        if (isolatedTicket && !recovery && !preparationFailed)
          verifyStintWorktree(root, started.stint);
        verifiedWorktree = true;
        if (recovery?.progress?.phase === "finalization" && (isolatedTicket || resolution)) {
          checkpointCommit = recoveredCheckpoint(started.stint);
          if (!checkpointCommit && resolution && status === "finished") await prepareResolution();
        }
        if (
          !checkpointCommit &&
          !preparationFailed &&
          (!resolution || mergeEvidence) &&
          !(
            (resolution || started.stint.cause?.mergeConflicts) &&
            (status !== "finished" ||
              !details.handoff ||
              hasUnresolvedHandoff(details.handoff.unresolved))
          ) &&
          !(
            setupError instanceof CoreTextError &&
            setupError.coreText.code === "workflow.dirtyFile" &&
            !attempt
          )
        )
          checkpointCommit = await createCheckpoint(
            worktree.path,
            {
              id,
              workItem,
              ticket,
              status,
            },
            (warnings) => {
              checkpointWarnings = warnings;
            },
            mergeEvidence,
          );
      } catch (error) {
        if (
          !fallback ||
          (error instanceof CoreTextError && error.coreText.code === "git.mergeUnresolved")
        )
          status = "failed";
        details.error =
          error instanceof CoreTextError &&
          (resolution || error.coreText.code === "git.mergeUnresolved")
            ? errorText(error)
            : {
                text: [
                  details.error?.text,
                  `Checkpoint failed: ${error instanceof Error ? error.message : String(error)}`,
                ]
                  .filter(Boolean)
                  .join("\n"),
              };
      }
      try {
        if (verifiedWorktree && !preparationFailed)
          checkpointWarnings.push(...committedRiskyPaths(worktree.path, baseCommit));
      } catch (error) {
        if (!fallback) status = "failed";
        details.error = {
          text: [details.error?.text, `Cannot inspect stint commits: ${String(error)}`]
            .filter(Boolean)
            .join("\n"),
        };
      }
      activeStintIds.delete(id);
      if (evidence && !details.findings)
        details.findings = {
          commit: baseCommit,
          findings: null,
          error: "stint.reviewEndedEarly",
        };
      if (unattendedFinish && status === "finished" && checkpointCommit && details.handoff) {
        try {
          append({
            type: "event",
            at: new Date().toISOString(),
            event: { type: "other", kind: "sequence_unattended_finish", update: {} },
          });
        } catch (error) {
          status = "failed";
          details.error = { text: `Could not record unattended finish: ${errorText(error).text}` };
        }
      }
      let automaticFix: StartIntent | undefined;
      let reReview: StartIntent | undefined;
      if (evidence && status === "finished" && checkpointCommit && details.findings?.findings) {
        try {
          const project = readProjectFiles();
          const indexed = indexStints(project.files);
          if (indexed.warnings.length) throw new Error("Stint history unavailable");
          const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
          const item = snapshot.workItems.find((entry) => entry.slug === workItem);
          const implementation =
            item &&
            snapshot.workflows[item.workflow]?.stages.find((stage) => stage.column === "implement");
          const selected = item && gateStints(item, snapshot.workflows);
          const current =
            selected?.map((stint) =>
              stint.id === id ? { ...stint, findings: details.findings } : stint,
            ) ?? [];
          const standing = reviewStanding(current, item?.reviewDecisions ?? [], item?.stage);
          const open = standing.open;
          if (
            item &&
            item.stage === started.stint.stage &&
            implementation &&
            selected?.at(-1)?.id === id &&
            standing.automaticFixes < 3 &&
            open.length
          ) {
            const history = indexed.stints;
            const agent =
              chosenModelAgent(history.filter((entry) => entry.workItem === workItem)) ??
              stageAgent(item, implementation.id, [...registry.values()], snapshot.workflows);
            automaticFix = {
              workItem,
              cause: {
                stage: item.stage,
                commit: checkpointCommit,
                automaticFix: {
                  reviewStintId: id,
                  reportCommit: details.findings.commit,
                  reportDigest: createHash("sha256")
                    .update(JSON.stringify(details.findings))
                    .digest("hex"),
                },
              },
              targetStage: item.stage,
              kind: "fix",
              findingIds: open.map((finding) => finding.id),
              agent,
              settings: workItemSettings(
                workItem,
                history.filter((entry) => entry.workItem === workItem),
                history,
                agent,
                snapshot.permissionLevel ?? defaultPermissionLevel,
                catalog.entries[agent]?.options,
              ),
              startId: randomUUID(),
              state: "close-pending",
              attempts: [],
            };
            writeStartIntent(root, automaticFix);
          }
        } catch (error) {
          automaticFix = undefined;
          details.error = { text: `automatic-fix-unrecorded: ${errorText(error).text}` };
        }
      }
      if (
        checks &&
        started.stint.kind === "fix" &&
        status === "finished" &&
        checkpointCommit &&
        details.handoff &&
        !hasUnresolvedHandoff(details.handoff.unresolved)
      ) {
        try {
          const project = readProjectFiles();
          const indexed = indexStints(project.files);
          if (indexed.warnings.length) throw new Error("Stint history unavailable");
          const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
          const item = snapshot.workItems.find((entry) => entry.slug === workItem);
          if (
            item?.stage === started.stint.stage &&
            (!started.stint.cause?.mergeConflicts ||
              snapshot.workflows[item.workflow].stages.find((stage) => stage.id === item.stage)
                ?.gate === "evidence") &&
            gateStints(item, snapshot.workflows).at(-1)?.id === id
          ) {
            const agent =
              chosenModelAgent(indexed.stints.filter((entry) => entry.workItem === workItem)) ??
              stageAgent(item, item.stage, [...registry.values()], snapshot.workflows);
            reReview = {
              workItem,
              cause: { stage: item.stage, commit: checkpointCommit, reReview: { fixStintId: id } },
              targetStage: item.stage,
              agent,
              settings: workItemSettings(
                workItem,
                indexed.stints.filter((entry) => entry.workItem === workItem),
                indexed.stints,
                agent,
                snapshot.permissionLevel ?? defaultPermissionLevel,
                catalog.entries[agent]?.options,
              ),
              startId: randomUUID(),
              state: "close-pending",
              attempts: [],
            };
            writeStartIntent(root, reReview);
          }
        } catch (error) {
          reReview = undefined;
          details.error = { text: `re-review-unrecorded: ${errorText(error).text}` };
        }
      }
      const { error, handoffError, ...rest } = details;
      // An explicitly finished ticket can also release a place and its dependants
      // within the existing authorization.
      const awaitingMerge =
        isolatedTicket &&
        status === "finished" &&
        checkpointCommit &&
        details.handoff &&
        (unattendedFinish || details.stopReason === "end_turn") &&
        resolvedInWorktree(worktree.path, workItem, ticket);
      try {
        const endedAt = new Date().toISOString();
        append({
          type: "ended",
          at: endedAt,
          status: preparationFailed ? "preparation-failed" : status,
          ...(preparationFailed ? { dependencySetupStarted: !!state.dependencySetupStarted } : {}),
          handoff: null,
          ...(preparationFailed ? {} : rest),
          ...(awaitingMerge ? { awaitingMerge: true as const } : {}),
          ...(error ? coreTextFields("error", error) : {}),
          ...(handoffError ? coreTextFields("handoffError", handoffError) : {}),
          ...(checkpointCommit ? { checkpointCommit } : {}),
          ...(checkpointWarnings.length ? { checkpointWarnings } : {}),
        });
        if (awaitingMerge && checkpointCommit && ticket !== null) {
          state.awaitingMerge = true;
          refresh();
          fillTicketPlaces(workItem);
          await enqueueMerge(workItem, {
            endedAt,
            ticket,
            merge: async () => {
              const project = readProjectFiles();
              const indexed = indexStints(project.files);
              // A blocked or older unclaimed result must stay ahead of this one.
              const next = outstandingMerge(indexed.stints, workItem);
              if (
                indexed.warnings.length ||
                next?.id !== id ||
                next.ticket !== ticket ||
                next.checkpointCommit !== checkpointCommit ||
                next.worktree.path !== worktree.path ||
                next.worktree.branch !== worktree.branch ||
                next.ticketMerge?.state !== "pending"
              )
                return;
              const result = await mergeFinishedTicket(
                root,
                project.worktreePaths.get(workItem),
                next,
                indexed.stints,
                append,
              );
              append({ type: "ticket_merge", at: new Date().toISOString(), result });
              refresh();
              if (result.state === "verified") fillTicketPlaces(workItem);
              else if (result.conflict) conflicts.watch(id, 0);
            },
          });
        }
      } finally {
        state.releaseOwnership?.();
        state.releaseOwnership = undefined;
        active.delete(state.id);
        refresh();
        if (resolution) conflicts.watch(resolution.stintId, 0);
        if (isolatedTicket) conflicts.placeFreed(workItem);
        if (isolatedTicket && !awaitingMerge) fillTicketPlaces(workItem);
        if (reReview && status === "finished") startReReview(reReview);
        if (automaticFix && status === "finished") {
          const intent = automaticFix;
          void (async () => {
            await startingIntents.get(workItem);
            if (closing || !approvalCurrent(intent)) return;
            reserveAndDispatch(
              transitionStartIntent(intent, { type: "approved" }),
              "close-pending",
            );
          })().catch((error) => console.error("Could not start automatic fix:", error));
        }
        const githubNumber = /^github-(\d+)$/.exec(workItem)?.[1];
        const githubRefresh =
          githubNumber &&
          githubSource?.getSnapshot().setup.tracker === "github-issues" &&
          refreshGithubDetail
            ? refreshGithubDetail(Number(githubNumber)).catch((error: unknown) => {
                console.error("Could not refresh GitHub detail after stint:", error);
                return false;
              })
            : undefined;
        if (
          ticket !== null &&
          !resolution &&
          (!isolatedTicket || awaitingMerge) &&
          unattendedFinish &&
          status === "finished" &&
          checkpointCommit &&
          details.handoff
        ) {
          void Promise.resolve(githubRefresh)
            .then((ready) => continueTicketSequence(started.stint.workItem, ready !== false))
            .catch((error) => console.error("Could not continue ticket sequence:", error));
        }
      }
    }
    let attempt: StintProcessAttempt | undefined = recovery?.attempt;
    let cleanedAttemptId: string | undefined;
    let resumeEstablished = false;
    let fallback = recovery?.state === "fallback";
    let setupError: unknown;
    let savedProgress: StintProgress = recovery?.progress ?? { phase: "work" };
    state.recordReply = (reply) => {
      if (!attempt) throw new Error("Agent reply has no recorded process attempt.");
      recordRecovery({ kind: "phase", attemptId: attempt.id, progress: { phase: "work", reply } });
    };
    function finishSettledStint() {
      if (
        (ticket !== null || started.stint.kind === "fix" || evidence) &&
        (!recovery || resumeEstablished) &&
        state.waiter &&
        !state.queue?.length &&
        !interruptedTurn &&
        !state.turnInterrupt &&
        !state.stopRequested &&
        !state.suspending &&
        !closing
      ) {
        const current = readStint(stintFiles, id);
        const project = readProjectFiles();
        const item = resolveProjectSnapshot(project, githubSource?.getSnapshot).workItems.find(
          (entry) => entry.slug === workItem,
        );
        const plan = current?.events.filter((event) => event.type === "plan").at(-1);
        if (
          current &&
          item?.stage === started.stint.stage &&
          (resolution ||
            started.stint.kind === "fix" ||
            evidence ||
            (isolatedTicket
              ? resolvedInWorktree(worktree.path, workItem, ticket)
              : item.tickets.some((entry) => entry.number === ticket && entry.resolved))) &&
          !pendingStintPermissions(current).length &&
          !pendingStintQuestions(current).length &&
          !current.events.some(
            (event) => event.type === "developer_message" && event.delivery === "uncertain",
          ) &&
          !(plan?.type === "plan" && plan.entries.some((entry) => entry.status !== "completed"))
        ) {
          state.appendConversation?.({ type: "conversation_state", state: "finishing" });
          state.finishing = true;
          unattendedFinish = true;
          const waiter = state.waiter;
          state.waiter = undefined;
          waiter({ kind: "finish" });
        }
      }
    }
    let sessionId = recovery?.sessionId;
    state.suspend = async () => {
      if (
        state.ending ||
        state.recoveryBlocked ||
        state.stopRequested ||
        recovery?.stopRequestedAt ||
        savedProgress.phase === "finalization"
      )
        return;
      if ((!preparedAgent && !recovery?.launch) || !sessionId) {
        state.interrupting = true;
        return;
      }
      state.suspending = true;
      let recorded = false;
      let persistenceError: unknown;
      try {
        recordRecovery({ kind: "resume", state: "suspending" });
        recorded = true;
      } catch (error) {
        persistenceError = error;
        state.recoveryBlocked = true;
      }
      state.setupCancellation?.abort();
      try {
        // Storage failure must not skip owned teardown, or permit a later cleanup callback to certify it.
        await (state.handle?.suspend?.() ?? state.handle?.cancel() ?? Promise.resolve());
        if (!recorded) throw persistenceError;
        // No new handle means startup's existing cleanup proof remains authoritative.
        if (!state.handle) return;
        if (!attempt || cleanedAttemptId !== attempt.id)
          throw new ProcessOwnershipError(
            "Verified process-tree cleanup is unavailable: the launcher provided no durable cleanup proof. Verify and stop old tools before restarting Stintwork. No checkpoint or completed suspension was recorded.",
          );
        recordRecovery({ kind: "resume", state: "suspended" });
      } catch (error) {
        blockOwnership(error);
      }
    };
    let setupTimer: ReturnType<typeof setTimeout> | undefined;
    let remainingSetupMs = recoverySetupTimeoutMs;
    let setupStarted = 0;
    let liveWaits = 0;
    let setupFinished = false;
    const reconciling = new Set(
      savedPermissions.map((request) => request.logicalRequestId ?? request.requestId),
    );
    let reconciled: () => void = () => {};
    const reconciliation = new Promise<void>((resolve) => {
      reconciled = resolve;
    });
    if (!reconciling.size) reconciled();
    let rejectSetup: (error: Error) => void = () => {};
    const setupFailure = new Promise<never>((_resolve, reject) => {
      rejectSetup = reject;
    });
    void setupFailure.catch(() => {});
    const abortSetup = () =>
      rejectSetup(
        state.setupCancellation?.signal.reason ??
          new CoreTextError({ code: "agent.stintCancelled" }),
      );
    state.setupCancellation?.signal.addEventListener("abort", abortSetup, { once: true });
    function clearSetupTimer() {
      clearTimeout(setupTimer);
      setupFinished = true;
      state.setupCancellation?.signal.removeEventListener("abort", abortSetup);
    }
    function armSetupTimer() {
      if (!recovery || setupFinished || liveWaits) return;
      setupStarted = Date.now();
      setupTimer = setTimeout(
        () =>
          rejectSetup(
            new Error(`Recovery setup exceeded ${recoverySetupTimeoutMs / 1000} seconds.`),
          ),
        remainingSetupMs,
      );
    }
    async function waitForPermission(request: Parameters<typeof permissions.wait>[1]) {
      // Only a real current-process callback pauses setup; saved requests do not.
      const setupWait = !!recovery && !setupFinished;
      if (setupWait && liveWaits++ === 0) {
        clearTimeout(setupTimer);
        remainingSetupMs -= Date.now() - setupStarted;
      }
      try {
        return await permissions.wait(id, request);
      } finally {
        if (setupWait && --liveWaits === 0) armSetupTimer();
      }
    }
    function recordAuthentication(error: unknown) {
      if (error instanceof AgentAuthenticationError && agent)
        agent.availability = {
          ...agent.availability,
          available: false,
          kind: "login-required",
          canStart: true,
          reason: error.coreText,
          checkedAt: new Date().toISOString(),
        };
    }
    function blockOwnership(error: unknown) {
      clearSetupTimer();
      state.recoveryBlocked = true;
      if (savedProgress.phase === "finalization") state.cleanupReason = errorText(error).text;
      if (
        error instanceof ProcessOwnershipError &&
        error.retryCleanup &&
        attempt &&
        savedProgress.phase === "finalization"
      ) {
        const verify = error.retryCleanup;
        const pendingAttempt = attempt;
        state.retryCleanup = async () => {
          await verify();
          recordRecovery({ kind: "cleanup", attemptId: pendingAttempt.id });
          cleanedAttemptId = pendingAttempt.id;
          state.recoveryBlocked = false;
          state.cleanupReason = undefined;
          state.retryCleanup = undefined;
          const { status, ...details } = completionOutcome(savedProgress.stopReason);
          await end(status, { stopReason: savedProgress.stopReason, ...details });
        };
      }
      clearQuestions(id);
      permissions.clear(id);
      rejectSetup(error instanceof Error ? error : new Error(String(error)));
      warn({
        path,
        ...coreTextFields(
          "message",
          coreText({ code: "recovery.blocked", params: { detail: errorText(error).text } }),
        ),
      });
      refresh();
    }
    async function failedRecovery(error: unknown) {
      clearSetupTimer();
      fallback = true;
      recordAuthentication(error);
      const reason = errorText(error).text;
      // This durable boundary precedes every fallback checkpoint, even for legacy logs.
      recordRecovery({ kind: "resume", state: "fallback", reason });
      await end("interrupted", { error: { text: `Could not resume stint: ${reason}` } });
    }
    armSetupTimer();
    try {
      if (state.suspending) return;
      if (recovery) {
        if (state.stopRequested || recovery.stopRequestedAt) {
          await end("stopped");
          return;
        }
        if (fallbackReason || fallback) {
          await failedRecovery(
            new Error(fallbackReason ?? recovery.reason ?? "Recovery previously failed."),
          );
          return;
        }
        verifyRecoveryWorktree(started.stint, recovery.progress?.phase === "finalization");
        if (recovery.stopRequestedAt || recovery.progress?.phase === "finalization") {
          const { status, ...details } = completionOutcome(savedProgress.stopReason);
          await end(status, {
            stopReason: savedProgress.stopReason,
            ...details,
            ...(savedProgress.error
              ? { error: { text: savedProgress.error, ...savedProgress.errorMessage } }
              : {}),
          });
          return;
        }
        if (!recovery.launch || !agent?.verifyRecovery)
          throw new Error("No recorded agent verifier.");
        preparedAgent = await Promise.race([
          agent.verifyRecovery(recovery.launch, worktree.path),
          setupFailure,
        ]);
      }
      if (state.stopRequested && recovery) {
        await end("stopped");
        return;
      }
      if (closing) throw new CoreTextError({ code: "server.stopping" });
      const promptSuffix = await beforeLaunch?.(append);
      if (!agent) throw new Error("The recorded agent is no longer registered.");
      const additionalDirectories = agent.capabilities.additionalDirectories
        ? await Promise.race([worktreeGitDirectories(worktree.path), setupFailure])
        : undefined;
      state.setupCancellation?.signal.throwIfAborted();
      const executable = preparedAgent?.executable ?? selected?.executable;
      if (
        executable?.identity &&
        executable.identity !== readExecutableIdentity(executable.path)?.identity
      )
        throw new CoreTextError({ code: "agent.cliChanged" });
      if (recovery) verifyRecoveryWorktree(started.stint);
      else if (isolatedTicket) {
        verifyStintWorktree(root, started.stint);
        checkTicketStart(workItem, ticket, started.stint.stage, state.briefBlockers);
      }
      if (resolution) await prepareResolution();
      const launchPermission =
        recovery?.launch?.permissionLevel ??
        readWorkItemPermission(root, workItem) ??
        brief.permissionLevel ??
        "edit-freely";
      if (!recovery && launchPermission !== (brief.permissionLevel ?? "edit-freely"))
        state.appendConversation?.({
          type: "other",
          kind: "settings_applied",
          update: { setting: "permissionLevel", value: launchPermission },
        });
      if (preparedAgent && !recovery)
        recordRecovery({
          kind: "launch",
          launch: {
            agent: preparedAgent.agent,
            source: preparedAgent.source,
            reason: preparedAgent.reason,
            executable: { ...preparedAgent.executable },
            adapterEntry: preparedAgent.adapterEntry,
            adapterVersion: preparedAgent.adapterVersion,
            cacheKey: preparedAgent.cacheKey,
            lockDigest: preparedAgent.lockDigest,
            host: adapterHost(),
            permissionLevel: launchPermission,
          },
        });
      let restored = stintSettings(readStint(stintFiles, id)?.events ?? [], launchPermission);
      const chosenPermission = recovery && readWorkItemPermission(root, workItem);
      if (
        chosenPermission &&
        chosenPermission !== (restored.pending.permissionLevel ?? restored.applied.permissionLevel)
      ) {
        state.appendConversation?.({
          type: "other",
          kind:
            chosenPermission === restored.applied.permissionLevel
              ? "settings_cancelled"
              : "settings_requested",
          update: {
            setting: "permissionLevel",
            value: chosenPermission,
            requestedAt: new Date().toISOString(),
          },
        });
        restored = stintSettings(readStint(stintFiles, id)?.events ?? [], launchPermission);
      }
      let firstConfigAdvertisement = !recovery;
      state.handle = (recovery ? agent.launch : (options.launchAgent ?? agent.launch))({
        agent: agent.id,
        ...(!recovery && started.stint.cause ? { attemptId: started.stint.id } : {}),
        cwd: worktree.path,
        ...(preparedAgent
          ? { preparedAgent }
          : selected?.executable
            ? { nativeExecutable: selected.executable.path }
            : {}),
        ...(additionalDirectories ? { additionalDirectories } : {}),
        prompt: recovery ? "" : brief.prompt + (promptSuffix ?? ""),
        languageInstruction: languageInstruction(brief.language),
        ...(recovery?.sessionId
          ? {
              resume: {
                sessionId: recovery.sessionId,
                progress: savedProgress,
                permissions: savedPermissions,
              },
            }
          : {}),
        permissionLevel: isPermissionLevel(restored.applied.permissionLevel)
          ? restored.applied.permissionLevel
          : "edit-freely",
        pendingSettings: restored.pending,
        restoredSettings: restored.applied,
        questions: brief.questions,
        handoffTimeoutMs,
        waitForReplies: !!state.conversational,
        awaitDeveloper: () =>
          new Promise((resolve) => {
            const reply = state.queue?.[0];
            if (reply) {
              state.recordReply?.(reply.id);
              state.queue?.shift();
              state.appendConversation?.({
                type: "reply_delivery",
                id: reply.id,
                delivery: "delivered",
              });
              resolve({ kind: "reply", ...reply });
            } else {
              state.waiter = resolve;
              state.appendConversation?.({ type: "conversation_state", state: "waiting" });
              finishSettledStint();
            }
          }),
        onProcess: (processAttempt) => {
          if (state.ending || state.suspending) return;
          recordRecovery({ kind: "attempt", attempt: processAttempt });
          attempt = processAttempt;
          state.attemptId = attempt.id;
        },
        onCleanup: (attemptId) => {
          if (state.ending || state.recoveryBlocked) return;
          try {
            if (attemptId !== attempt?.id) throw new Error("Cleanup names a different attempt.");
            recordRecovery({ kind: "cleanup", attemptId });
            cleanedAttemptId = attemptId;
          } catch (error) {
            throw new ProcessOwnershipError(
              `Cannot persist verified process cleanup: ${errorText(error).text}. Repair the stint log and restart Stintwork. No checkpoint was started.`,
            );
          }
        },
        onSession: (openedSessionId) => {
          if (state.ending || state.suspending || state.stopRequested) return;
          if (!attempt) throw new Error("Agent session has no recorded process attempt.");
          recordRecovery({ kind: "session", attemptId: attempt.id, sessionId: openedSessionId });
          sessionId = openedSessionId;
        },
        onPhase: (phase, result) => {
          if (state.ending || state.suspending || (state.stopRequested && phase === "work")) return;
          if (!attempt) throw new Error("Agent phase has no recorded process attempt.");
          if (phase === "work") {
            state.turnWorking = true;
            interruptedTurn = false;
          }
          if (phase === "waiting" && result.interrupted) interruptedTurn = true;
          else if (phase === "waiting") state.turnWorking = false;
          if (phase === "waiting" && state.turnInterrupt) {
            state.recordInterrupt?.("landed");
            state.turnInterrupt = undefined;
          }
          const output = collectedOutput(result);
          const progress = {
            phase,
            ...(typeof result.reply === "string" ? { reply: result.reply } : {}),
            ...(result.stopReason && savedProgress.stopReason === undefined
              ? { stopReason: result.stopReason }
              : {}),
            ...(output.handoff !== undefined && savedProgress.handoff === undefined
              ? { handoff: output.handoff }
              : {}),
            ...(output.findings !== undefined && savedProgress.findings === undefined
              ? { findings: output.findings }
              : {}),
            ...(typeof result.findingsRepairFirstRawReply === "string"
              ? { findingsRepairFirstRawReply: result.findingsRepairFirstRawReply }
              : {}),
            ...(result.handoffError && savedProgress.handoffError === undefined
              ? { handoffError: result.handoffError }
              : {}),
          };
          recordRecovery({ kind: "phase", attemptId: attempt.id, progress });
          if (state.conversational && phase === "work")
            state.appendConversation?.({ type: "conversation_state", state: "working" });
          if (state.conversational && phase === "waiting")
            state.appendConversation?.({ type: "conversation_state", state: "waiting" });
          if (phase === "work") workStarted = true;
          savedProgress = { ...savedProgress, ...progress, reply: progress.reply };
        },
        ...(evidence
          ? {
              afterTurnRequests: [
                handoffRequest,
                reReviewIds?.length ? reReviewFindingsRequest(reReviewIds) : findingsRequest,
              ],
            }
          : {}),
        onEvent: (event) => {
          if (state.ending || state.suspending) return;
          catalog.record(agentId, event, true, firstConfigAdvertisement);
          if (event.type === "other" && event.kind === "config_option_update")
            firstConfigAdvertisement = false;
          append({ type: "event", at: new Date().toISOString(), event });
          if (event.type === "permission_request" && event.logicalRequestId)
            reconciling.delete(event.logicalRequestId);
          if (event.type === "permission_delivery" && event.outcome === "retired") {
            const saved = savedPermissions.find((request) => request.requestId === event.requestId);
            if (saved) reconciling.delete(saved.logicalRequestId ?? saved.requestId);
          }
          if (!reconciling.size) reconciled();
        },
        onQuestion: async (request, { forwarded }) => {
          if (
            closing ||
            state.ending ||
            state.suspending ||
            request.mode !== "form" ||
            !("requestedSchema" in request) ||
            !request.requestedSchema ||
            typeof request.requestedSchema !== "object" ||
            Array.isArray(request.requestedSchema)
          )
            return { action: "cancel" as const };
          const requestId = randomUUID();
          const schema = request.requestedSchema as Record<string, unknown>;
          const pending = questions.get(id) ?? new Map();
          questions.set(id, pending);
          let resolveAnswer: (response: QuestionResponse) => void = () => {};
          let complete: () => void = () => {};
          let fail: (error: unknown) => void = () => {};
          const completion = new Promise<void>((resolve, reject) => {
            complete = resolve;
            fail = reject;
          });
          void completion.catch(() => {});
          const answer = new Promise<QuestionResponse>((resolve) => {
            resolveAnswer = resolve;
          });
          const item = { resolve: resolveAnswer, schema, completion, complete, fail };
          pending.set(requestId, item);
          try {
            append({
              type: "event",
              at: new Date().toISOString(),
              event: {
                type: "question_request",
                requestId,
                message: request.message,
                questions: questionsFromSchema(schema),
                schema,
              },
            });
          } catch (error) {
            pending.delete(requestId);
            if (!pending.size && questions.get(id) === pending) questions.delete(id);
            throw error;
          }
          const setupWait = !!recovery && !setupFinished;
          if (setupWait && liveWaits++ === 0) {
            clearTimeout(setupTimer);
            remainingSetupMs -= Date.now() - setupStarted;
          }
          let response: Awaited<typeof answer>;
          try {
            response = await answer;
          } finally {
            if (setupWait && --liveWaits === 0) armSetupTimer();
          }
          void (async () => {
            try {
              if (response.action !== "cancel") await forwarded;
              if (!state.suspending) {
                append({
                  type: "event",
                  at: new Date().toISOString(),
                  event: {
                    type: "question_answer",
                    requestId,
                    answers: response.action === "accept" ? response.content : {},
                    outcome: response.action,
                  },
                });
              }
              complete();
            } catch (error) {
              fail(error);
            } finally {
              pending.delete(requestId);
              if (!pending.size && questions.get(id) === pending) questions.delete(id);
            }
          })();
          return response;
        },
        onPermission: (request) =>
          closing
            ? Promise.resolve({ outcome: { outcome: "cancelled" as const } })
            : waitForPermission(request),
      });
      if (!state.handle.ready) workStarted = true;
      state.completion = state.handle.done
        .then(
          ({
            stopReason,
            handoff,
            handoffError,
            findings,
            findingsError,
            findingsRawReply,
            findingsFirstRawReply,
          }) => {
            if (state.suspending) return;
            if (
              !closing &&
              !state.startReady &&
              state.setupCancellation?.signal.aborted &&
              !state.stopRequested
            )
              return end("failed", { error: errorText(state.setupCancellation.signal.reason) });
            if (state.stopRequested && recovery && !resumeEstablished) return end("stopped");
            if (recovery && !resumeEstablished && savedProgress.phase !== "finalization")
              return failedRecovery(
                setupError ??
                  new Error("The replacement process ended before recovery setup completed."),
              );
            const { status, ...details } = completionOutcome(stopReason);
            return end(status, {
              stopReason,
              ...collectedOutput({
                handoff: handoff ?? savedProgress.handoff ?? null,
                findings: evidence
                  ? (findings ?? savedProgress.findings?.findings ?? null)
                  : undefined,
                findingsError: findingsError ?? savedProgress.findings?.error,
                findingsRawReply: findingsRawReply ?? savedProgress.findings?.rawReply,
                findingsFirstRawReply:
                  findingsFirstRawReply ?? savedProgress.findings?.firstRawReply,
              }),
              ...(savedProgress.findings ? { findings: savedProgress.findings } : {}),
              ...(handoffError ? { handoffError: { text: handoffError } } : {}),
              ...details,
            });
          },
          (error: unknown) => {
            if (error instanceof ProcessOwnershipError) return blockOwnership(error);
            if (state.suspending) return;
            if (state.stopRequested) return end("stopped");
            if (!closing && !state.startReady && state.setupCancellation?.signal.aborted)
              return end("failed", { error: errorText(state.setupCancellation.signal.reason) });
            recordAuthentication(error);
            if (recovery && !resumeEstablished && savedProgress.phase !== "finalization")
              return failedRecovery(setupError ?? error);
            return end(closing || (recovery && !resumeEstablished) ? "interrupted" : "failed", {
              error: errorText(error),
            });
          },
        )
        .catch((error: unknown) => {
          console.error("Could not record the end of a stint:", error);
        });
      await Promise.race([
        Promise.all([state.handle.ready, reconciliation]),
        setupFailure,
        ...(recovery ? [state.completion] : []),
      ]);
      clearSetupTimer();
      if (state.suspending || state.stopRequested || state.recoveryBlocked) return;
      state.startReady = true;
      if (recovery) {
        if (state.ending) return;
        recordRecovery({ kind: "resume", state: "resumed" });
        refresh();
      }
      resumeEstablished = true;
      finishSettledStint();
      if (agent.detectAvailability) {
        agent.availability = {
          ...agent.availability,
          available: true,
          canStart: true,
          kind: undefined,
          reason: undefined,
          checkedAt: new Date().toISOString(),
        };
        send({ type: "availability", agent: agent.id, availability: agent.availability });
        refresh();
      }
    } catch (error) {
      clearSetupTimer();
      if (state.ending && !state.completion) throw error;
      if (state.suspending || state.recoveryBlocked) {
        await state.completion;
        return;
      }
      setupError = error;
      recordAuthentication(error);
      const reason =
        state.stopRequested && !state.handle
          ? coreText({ code: "agent.preparationCancelled" })
          : errorText(error);
      if (state.completion) {
        if ((recovery && !resumeEstablished) || state.setupCancellation?.signal.aborted)
          await state.handle?.cancel();
        await state.completion;
      } else if (state.stopRequested) await end("stopped");
      else if (recovery) await failedRecovery(error);
      else
        await end(
          closing || recovery ? "interrupted" : state.stopRequested ? "stopped" : "failed",
          state.stopRequested
            ? {}
            : {
                error: reason,
              },
        );
      if (agent?.detectAvailability && agent.availability?.kind !== "login-required")
        agent.availability = {
          ...agent.availability,
          available: false,
          canStart: true,
          kind: state.stopRequested ? "not-prepared" : "preparation-failed",
          reason,
        };
      if (agent) send({ type: "availability", agent: agent.id, availability: agent.availability });
      refresh();
      return reason;
    }
  }

  app.post("/api/stints/:stintId/recovery/retry", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-recovery-retry" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return context.json({ code: "invalid-recovery-retry" }, 400);
    const state = active.get(context.req.param("stintId"));
    if (!state?.retryRecovery || state.recoveryRetrying || closing)
      return context.json({ code: "recovery-not-retryable" }, 409);
    state.recoveryRetrying = true;
    try {
      await state.retryRecovery();
      if (state.recoveryBlocked || closing)
        return context.json({ code: "cleanup-blocked", cleanupReason: state.cleanupReason }, 409);
      return context.json({ status: "recovering" }, 202);
    } finally {
      state.recoveryRetrying = false;
    }
  });

  app.post("/api/work-items/:slug/permission-level", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-settings" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      !("permissionLevel" in body) ||
      !isPermissionLevel(body.permissionLevel)
    )
      return context.json({ code: "invalid-settings" }, 400);
    const slug = context.req.param("slug");
    const item = resolveProjectSnapshot(
      readProjectFiles(),
      githubSource?.getSnapshot,
    ).workItems.find((entry) => entry.slug === slug);
    if (!item) return context.json({ code: "work-item-not-found" }, 404);
    if (item.merged) return context.json({ code: "start-in-progress" }, 409);
    if (item.activeStint || hasActive(slug) || startingIntents.has(slug)) {
      setWorkItemPermission(slug, body.permissionLevel);
      refresh();
      return context.json({ permissionLevel: body.permissionLevel });
    }
    const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
    try {
      const intent = readStartIntent(root, slug);
      if (intent && ["ready", "starting", "uncertain"].includes(intent.state))
        return context.json({ code: "start-in-progress" }, 409);
      setWorkItemPermission(slug, body.permissionLevel);
      if (intent && ["blocked", "failed", "close-pending"].includes(intent.state))
        writeStartIntent(root, {
          ...intent,
          settings: { ...intent.settings, permissionLevel: body.permissionLevel },
          ...(intent.creationChoice
            ? {
                creationChoice: { ...intent.creationChoice, permissionLevel: body.permissionLevel },
              }
            : {}),
        });
    } finally {
      release();
    }
    refresh();
    return context.json({ permissionLevel: body.permissionLevel });
  });

  app.post("/api/stints/:stintId/settings", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-settings" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      !("setting" in body) ||
      !("value" in body) ||
      typeof body.value !== "string" ||
      !body.value.trim() ||
      body.value.length > 200 ||
      (body.setting !== "permissionLevel" &&
        body.setting !== "model" &&
        body.setting !== "reasoning_effort" &&
        body.setting !== "speed")
    )
      return context.json({ code: "invalid-settings" }, 400);
    const id = context.req.param("stintId");
    const stint = readStint(stintFiles, id);
    const state = conversationTarget(id, context.req.header("x-stint-attempt"));
    if (
      !stint ||
      !state?.handle?.queueSetting ||
      !state.appendConversation ||
      state.ending ||
      state.finishing ||
      state.suspending ||
      state.stopRequested
    )
      return context.json({ code: "ended" }, 409);
    if (body.setting === "permissionLevel" && !isPermissionLevel(body.value))
      return context.json({ code: "invalid-settings" }, 400);
    if (
      body.setting !== "permissionLevel" &&
      !settingOption(stintConfigOptions(stint.events), body.setting)
    )
      return context.json({ code: "invalid-settings" }, 400);
    if (body.setting === "permissionLevel" && isPermissionLevel(body.value)) {
      setWorkItemPermission(stint.workItem, body.value);
      refresh();
      return context.json({ stintId: id }, 202);
    }
    const settings = stintSettings(stint.events, stint.brief.permissionLevel ?? "edit-freely");
    const current =
      settings.applied[body.setting] ??
      (body.setting === "permissionLevel"
        ? undefined
        : settingOption(stintConfigOptions(stint.events), body.setting)?.currentValue);
    const cancel = settings.pending[body.setting] !== undefined && body.value === current;
    state.appendConversation({
      type: "other",
      kind: cancel ? "settings_cancelled" : "settings_requested",
      update: { setting: body.setting, value: body.value, requestedAt: new Date().toISOString() },
    });
    state.handle.queueSetting(body.setting, cancel ? undefined : body.value);
    refresh();
    return context.json({ stintId: id }, 202);
  });
  app.on(["PATCH", "DELETE"], "/api/stints/:stintId/replies/:replyId", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    let text: string | undefined;
    if (context.req.method === "PATCH") {
      if (
        context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return context.json({ code: "invalid-reply" }, 400);
      const body: unknown = await context.req.json().catch(() => null);
      if (
        !body ||
        typeof body !== "object" ||
        !("text" in body) ||
        typeof body.text !== "string" ||
        !body.text.trim() ||
        body.text.length > 100_000
      )
        return context.json({ code: "invalid-reply" }, 400);
      text = body.text;
    }
    const id = context.req.param("stintId");
    const replyId = context.req.param("replyId");
    const state = conversationTarget(id, context.req.header("x-stint-attempt"));
    const index = state?.queue?.findIndex((reply) => reply.id === replyId) ?? -1;
    if (
      index < 0 ||
      !state?.queue ||
      !state.appendConversation ||
      state.ending ||
      state.suspending ||
      state.stopRequested
    )
      return context.json({ code: "reply-delivered" }, 409);
    if (text !== undefined) {
      state.appendConversation({ type: "reply_edit", id: replyId, text });
      state.queue[index] = { id: replyId, text };
      state.accepted?.set(replyId, text);
    } else {
      state.appendConversation({ type: "reply_delivery", id: replyId, delivery: "withdrawn" });
      state.queue.splice(index, 1);
    }
    refresh();
    return context.json({ stintId: id }, 202);
  });
  for (const action of ["replies", "finish"] as const)
    app.post(`/api/stints/:stintId/${action}`, async (context) => {
      const origin = context.req.header("origin");
      if (origin && origin !== new URL(context.req.url).origin)
        return context.json({ code: "origin-mismatch" }, 403);
      const id = context.req.param("stintId");
      const stint = readStint(stintFiles, id);
      const state = conversationTarget(id, context.req.header("x-stint-attempt"));
      let reply: { id: string; text: string } | undefined;
      if (action === "replies") {
        if (
          context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !==
          "application/json"
        )
          return context.json({ code: "invalid-reply" }, 400);
        const body: unknown = await context.req.json().catch(() => null);
        if (
          !body ||
          typeof body !== "object" ||
          !("id" in body) ||
          typeof body.id !== "string" ||
          !body.id.trim() ||
          body.id.length > 200 ||
          !("text" in body) ||
          typeof body.text !== "string" ||
          !body.text.trim() ||
          body.text.length > 100_000
        )
          return context.json({ code: "invalid-reply" }, 400);
        reply = { id: body.id, text: body.text };
        const accepted = state?.accepted?.get(reply.id);
        if (accepted !== undefined)
          return accepted === reply.text
            ? context.json({ stintId: id }, 202)
            : context.json({ code: "duplicate-id" }, 409);
        const previous = stint?.events.find(
          (event) => event.type === "developer_message" && event.id === reply?.id,
        );
        if (previous?.type === "developer_message")
          return previous.text === reply.text
            ? context.json({ stintId: id }, 202)
            : context.json({ code: "duplicate-id" }, 409);
      }
      if (
        action === "finish" &&
        (state?.finishing ||
          stint?.events.some(
            (event) => event.type === "conversation_state" && event.state === "finishing",
          ))
      )
        return context.json({ stintId: id }, 202);
      if (
        !state ||
        !stint ||
        !state.conversational ||
        !state.appendConversation ||
        state.ending ||
        state.stopRequested ||
        state.suspending
      )
        return context.json({ code: "ended" }, 409);
      if (state.finishing) return context.json({ code: "finishing" }, 409);
      if (state !== conversationTarget(id, context.req.header("x-stint-attempt")))
        return context.json({ code: "ended" }, 409);
      if (reply) {
        state.appendConversation?.({ type: "developer_message", ...reply, delivery: "queued" });
        state.accepted ??= new Map();
        state.accepted.set(reply.id, reply.text);
        state.queue ??= [];
        state.queue.push(reply);
        if (state.waiter) {
          const waiter = state.waiter;
          state.recordReply?.(reply.id);
          state.waiter = undefined;
          state.queue.shift();
          state.appendConversation?.({
            type: "reply_delivery",
            id: reply.id,
            delivery: "delivered",
          });
          waiter({ kind: "reply", ...reply });
        }
      } else {
        if (state.queue?.length) return context.json({ code: "replies-queued" }, 409);
        if (pendingStintPermissions(stint).length)
          return context.json({ code: "permission-pending" }, 409);
        if (!state.waiter) return context.json({ code: "agent-working" }, 409);
        const waiter = state.waiter;
        state.appendConversation?.({ type: "conversation_state", state: "finishing" });
        state.finishing = true;
        state.waiter = undefined;
        waiter({ kind: "finish" });
      }
      return context.json({ stintId: id }, 202);
    });
  app.post("/api/stints/:stintId/plans/:requestId", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json({ code: "invalid-plan-answer" }, 400);
    const body: unknown = await context.req.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !("action" in body) ||
      (body.action !== "implement" && body.action !== "revise")
    )
      return context.json({ code: "invalid-plan-answer" }, 400);
    const id = context.req.param("stintId");
    const state = active.get(id);
    if (!state || state.ending || state.stopRequested || state.suspending)
      return context.json({ code: "ended" }, 409);
    if (state.finishing) return context.json({ code: "finishing" }, 409);
    if (
      body.action === "revise" &&
      (!("text" in body) ||
        typeof body.text !== "string" ||
        !body.text.trim() ||
        body.text.length > 100_000 ||
        !state.appendConversation)
    )
      return context.json({ code: "invalid-plan-revision" }, 400);
    const attemptId =
      "attemptId" in body && typeof body.attemptId === "string" ? body.attemptId : undefined;
    const reply =
      body.action === "revise" && "text" in body && typeof body.text === "string"
        ? { id: randomUUID(), text: body.text }
        : undefined;
    const result = await permissions.answerPlan(
      id,
      context.req.param("requestId"),
      attemptId,
      body.action,
      "optionId" in body && typeof body.optionId === "string" ? body.optionId : undefined,
      reply
        ? () => {
            state.appendConversation?.({
              type: "developer_message",
              ...reply,
              priority: "plan-revision",
              delivery: "queued",
            });
            state.accepted ??= new Map();
            state.accepted.set(reply.id, reply.text);
            state.queue ??= [];
            state.queue.unshift(reply);
          }
        : undefined,
    );
    if ("code" in result) {
      if (reply && result.code === "permission-delivery-failed") {
        state.queue = state.queue?.filter((item) => item.id !== reply.id);
        state.appendConversation?.({
          type: "reply_delivery",
          id: reply.id,
          delivery: "undelivered",
        });
      }
      return context.json(result, 409);
    }
    if (reply) {
      if (state.waiter && state.queue?.[0]?.id === reply.id) {
        const waiter = state.waiter;
        state.recordReply?.(reply.id);
        state.waiter = undefined;
        state.queue.shift();
        state.appendConversation?.({ type: "reply_delivery", id: reply.id, delivery: "delivered" });
        waiter({ kind: "reply", ...reply });
      }
    }
    return context.json({ requestId: context.req.param("requestId"), optionId: result.optionId });
  });
  app.post("/api/stints/:stintId/interrupt", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json({ code: "origin-mismatch" }, 403);
    const id = context.req.param("stintId");
    const state = conversationTarget(id, context.req.header("x-stint-attempt"));
    const requestId = context.req.header("idempotency-key");
    if (requestId !== undefined && (!requestId.trim() || requestId.length > 200))
      return context.json({ code: "invalid-interrupt-id" }, 400);
    if (
      !state?.conversational ||
      !state.handle?.interruptTurn ||
      !state.recordInterrupt ||
      state.ending ||
      state.suspending ||
      state.stopRequested ||
      state.finishing
    )
      return context.json({ code: "interrupt-unavailable" }, 409);
    const previous = requestId ? state.interruptIds?.get(requestId) : undefined;
    if (state.waiter && !state.turnInterrupt && !previous)
      return context.json({ stintId: id }, 202);
    if (!state.turnWorking && !state.turnInterrupt && !previous)
      return context.json({ code: "interrupt-unavailable" }, 409);
    if (!state.turnInterrupt && !previous) {
      state.recordInterrupt("requested");
      state.turnInterrupt = state.handle.interruptTurn();
    }
    const pending = previous ?? state.turnInterrupt;
    if (!pending) return context.json({ code: "interrupt-unavailable" }, 409);
    if (requestId) {
      state.interruptIds ??= new Map();
      state.interruptIds.set(requestId, pending);
    }
    try {
      await pending;
      return context.json({ stintId: id }, 202);
    } catch {
      if (requestId) state.interruptIds?.delete(requestId);
      if (state.turnInterrupt === pending) {
        state.recordInterrupt("failed");
        state.turnInterrupt = undefined;
      }
      return context.json({ code: "interrupt-failed" }, 502);
    }
  });
  app.post("/api/stints/:stintId/confirm-agent", (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
        403,
      );
    const state = active.get(context.req.param("stintId"));
    if (!state?.confirmSource || state.stopRequested)
      return context.json(coreTextWire({ reason: coreText({ code: "stint.notRunning" }) }), 409);
    state.confirmSource();
    return context.json({ ok: true });
  });
  app.post("/api/stints/:stintId/stop", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
        403,
      );
    const id = context.req.param("stintId");
    const state = active.get(id);
    if (
      !state ||
      state.ending ||
      state.suspending ||
      state.recoveryBlocked ||
      !state.releaseOwnership
    )
      return context.json(coreTextWire({ reason: coreText({ code: "stint.notRunning" }) }), 409);
    if (!state.stopRequested) {
      state.recordStop?.();
      state.stopRequested = true;
      clearQuestions(id);
      permissions.clear(id, false);
      state.setupCancellation?.abort();
      await state.handle?.cancel();
    }
    return context.json(coreTextWire({ stintId: id }), 202);
  });
  app.post("/api/stints", async (context) => {
    const origin = context.req.header("origin");
    if (origin && origin !== new URL(context.req.url).origin)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
        403,
      );
    if (
      context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return context.json(coreTextWire({ reason: coreText({ code: "server.jsonStart" }) }), 400);
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.json(coreTextWire({ reason: coreText({ code: "server.invalidJson" }) }), 400);
    }
    if (
      !body ||
      typeof body !== "object" ||
      !("workItem" in body) ||
      typeof body.workItem !== "string" ||
      ("ticket" in body &&
        body.ticket !== null &&
        (!Number.isSafeInteger(body.ticket) || (body.ticket as number) <= 0)) ||
      ("retryStintId" in body && (typeof body.retryStintId !== "string" || !body.retryStintId)) ||
      ("agent" in body && typeof body.agent !== "string") ||
      ("permissionLevel" in body && !isPermissionLevel(body.permissionLevel)) ||
      (["model", "reasoning_effort", "speed"] as const).some(
        (setting) =>
          setting in body &&
          (typeof (body as Record<string, unknown>)[setting] !== "string" ||
            !(body as Record<string, string>)[setting].trim() ||
            (body as Record<string, string>)[setting].length > 200),
      ) ||
      ("conversational" in body && typeof body.conversational !== "boolean")
    ) {
      return context.json(
        coreTextWire({
          reason: coreText({ code: "stint.chooseStart" }),
        }),
        400,
      );
    }
    if ("agent" in body && !registry.has(body.agent as string))
      return context.json(
        coreTextWire({
          reason: coreText({
            code: "agent.notRegistered",
            params: { agent: body.agent as string },
          }),
        }),
        400,
      );
    return startStint(context, body as StartBody);
  });
  type StartBody = {
    retryStintId?: string;
    workItem: string;
    ticket?: number | null;
    agent?: string;
    permissionLevel?: PermissionLevel;
    model?: string;
    reasoning_effort?: string;
    speed?: string;
    modelFallback?: string;
    conversational?: boolean;
  };
  async function startStint(
    context: Context,
    body: StartBody,
    cause?: Stint["cause"],
    startId?: string,
    confirmedPreparation?: unknown,
    ticketScope?: StartIntent["scope"],
  ) {
    if (closing)
      return context.json(coreTextWire({ reason: coreText({ code: "server.stopping" }) }), 503);
    const slug = body.workItem;
    const permissionAtStart = readWorkItemPermission(root, slug);
    const resolution = cause?.ticketResolution;
    const mergeProject = readProjectFiles();
    const pending = outstandingMerge(indexStints(mergeProject.files).stints, slug);
    if (
      !resolution &&
      pending &&
      (pending.ticketMerge?.state === "blocked" ||
        !body.ticket ||
        pending.ticket === body.ticket ||
        !ticketOwners.has(slug) ||
        !ticketStillEligible(slug, body.ticket))
    )
      return context.json({ code: "ticket-merge-unverified" }, 409);
    const existingMerge = conflictState(mergeProject.worktreePaths.get(slug));
    if (resolution && existingMerge?.mainCommit !== resolution.tip)
      return context.json({ code: "ticket-merge-unverified" }, 409);
    if (existingMerge && !resolution) {
      const recorded =
        indexStints(mergeProject.files).stints.find(
          (stint) =>
            stint.workItem === slug &&
            stint.cause?.mergeConflicts?.mainCommit === existingMerge.mainCommit,
        )?.cause ?? readStartIntent(root, slug)?.cause;
      if (
        !cause?.mergeConflicts ||
        cause.mergeConflicts.mainCommit !== existingMerge.mainCommit ||
        !recorded?.mergeConflicts ||
        recorded.mergeConflicts.mainBranch !== cause.mergeConflicts.mainBranch ||
        recorded.reviewNote !== cause.reviewNote
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "ship.mergeInProgress" }) }),
          409,
        );
    }
    const fixBrief = cause?.reviewNote
      ? {
          noteId: cause.reviewNote,
          ...(cause.mergeConflicts ? { mergeConflicts: cause.mergeConflicts } : {}),
        }
      : cause?.automaticFix
        ? {
            reviewStintId: cause.automaticFix.reviewStintId,
            findingIds: readStartIntent(root, slug)?.findingIds ?? [],
          }
        : undefined;
    if (!cause && (startingIntents.has(slug) || checkingIntents.has(slug)))
      return context.json(coreTextWire({ reason: coreText({ code: "stint.alreadyActive" }) }), 409);
    const githubStart = githubWorkItem(slug);
    if (githubStart && hasActive(slug))
      return context.json(coreTextWire({ reason: coreText({ code: "stint.alreadyActive" }) }), 409);
    if (githubStart && workflowWrites.has(slug))
      return context.json(coreTextWire({ reason: coreText({ code: "gate.activeWrite" }) }), 409);
    if (githubStart) workflowWrites.add(slug);
    try {
      if (!cause) {
        const history = indexStints(readProjectFiles().files).stints.filter(
          (stint) => stint.workItem === slug,
        );
        const agent = body.model
          ? (agentForModel(body.model) ?? body.agent)
          : (chosenModelAgent(history) ?? body.agent);
        if (agent) body = { ...body, agent };
      }
      let result = await prepareStintBrief(
        readProjectFiles,
        body.workItem,
        "ticket" in body ? (body.ticket as number | null) : null,
        root,
        registry,
        "agent" in body ? (body.agent as string) : undefined,
        "permissionLevel" in body ? (body.permissionLevel as PermissionLevel) : undefined,
        githubSource,
        fixBrief,
        startId,
        resolution?.stintId,
        cause?.reReview,
      );
      await yieldImmediate();
      refresh();
      await yieldImmediate();
      if ("reason" in result)
        return context.json(
          coreTextWire({ reason: result.reason }),
          result.status === 404 ? 409 : result.status,
        );
      const { workItem, ticket } = result;
      const agentId = "agent" in body ? (body.agent as string) : result.brief.agent;
      const explicitSettings = new Set(Object.keys(body));
      if (!cause) {
        const history = indexStints(readProjectFiles().files).stints;
        const defaults = workItemSettings(
          slug,
          history.filter((stint) => stint.workItem === slug),
          history,
          agentId,
          resolveProjectSnapshot(readProjectFiles(), githubSource?.getSnapshot).permissionLevel ??
            defaultPermissionLevel,
          catalog.entries[agentId]?.options,
        );
        body = { ...defaults, ...body };
        result = await prepareStintBrief(
          readProjectFiles,
          body.workItem,
          body.ticket ?? null,
          root,
          registry,
          agentId,
          body.permissionLevel,
          githubSource,
          fixBrief,
        );
        if ("reason" in result)
          return context.json(
            coreTextWire({ reason: result.reason }),
            result.status === 404 ? 409 : result.status,
          );
      }
      const agent = registry.get(agentId);
      if (!agent)
        return context.json(
          coreTextWire({
            reason: coreText({ code: "agent.notRegistered", params: { agent: agentId } }),
          }),
          400,
        );
      const quietLoad = quietModelLoads.get(agentId);
      if (quietLoad) {
        quietLoad.controller.abort();
        await quietLoad.done;
      }
      await refreshAgentAvailability(agent, true);
      if (
        cause &&
        agent.availability?.available === false &&
        (agent.availability.kind === "login-required" ||
          (!cause.create && !confirmedPreparation && agent.availability.kind === "incompatible"))
      )
        return context.json(
          coreTextWire({
            reason:
              agent.availability.reason ??
              coreText({
                code: "agent.unavailable",
                params: {
                  agent: agent.displayName,
                  command: agent.capabilities.authenticationRequired.loginCommand,
                },
              }),
          }),
          409,
        );
      const unavailable = agentUnavailable(agent);
      if (unavailable) return context.json(coreTextWire({ reason: unavailable }), 409);
      if (isChecking(workItem.slug))
        return context.json(
          coreTextWire({ reason: coreText({ code: "stint.checksActive" }) }),
          409,
        );
      const localTicket = resolution
        ? (body.ticket ?? undefined)
        : ticket && !workItem.github && result.stage.column === "implement"
          ? ticket.number
          : undefined;
      if (body.retryStintId && !localTicket) return context.json({ code: "invalid-retry" }, 409);
      if (localTicket && !cause && mergeProject.worktreePaths.has(slug)) {
        try {
          checkTicketStart(slug, localTicket, result.stage.id);
        } catch (error) {
          return context.json(coreTextWire({ reason: errorText(error) }), 409);
        }
      }
      if (
        !availablePlace(slug, localTicket) ||
        (!cause && startingIntents.has(slug)) ||
        (!githubStart && workflowWrites.has(workItem.slug))
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "stint.alreadyActive" }) }),
          409,
        );
      if (
        resolveProjectSnapshot(readProjectFiles(), githubSource?.getSnapshot).workItems.find(
          ({ slug }) => slug === workItem.slug,
        )?.stage !== workItem.stage
      )
        return context.json(
          coreTextWire({ reason: coreText({ code: "stint.stageChanged" }) }),
          409,
        );
      if (closing)
        return context.json(coreTextWire({ reason: coreText({ code: "server.stopping" }) }), 503);
      const baseline =
        localTicket && !resolution
          ? ticketBaseline(
              { ...workItem, nextStart: readStartIntent(root, slug) },
              result.stage.id,
              result.workflows,
            )
          : {};
      const state: ActiveStint = {
        id: startId ?? randomUUID(),
        workItem: workItem.slug,
        localTicket,
        setupCancellation: new AbortController(),
        conversational: "conversational" in body && body.conversational === true,
      };
      try {
        state.releaseOwnership = claimOwner(slug, !!localTicket);
        if (localTicket && !resolution) {
          const { stints, warnings } = indexStints(readProjectFiles().files);
          const history = stints.filter(
            (s) => s.workItem === slug && s.stage === result.stage.id && s.ticket === localTicket,
          );
          const paused = pausedTickets(
            stageHistory(workItem, result.workflows),
            result.stage.id,
          ).get(localTicket);
          const marker = paused?.recovery?.attempt?.marker;
          if (
            warnings.length ||
            history.some((s) => s.status === "running") ||
            (body.retryStintId && paused?.id !== body.retryStintId) ||
            (marker && systemProcesses.read().some((row) => row.command.includes(marker)))
          )
            throw new CoreTextError({ code: "brief.retryChanged" });
          const intent = readStartIntent(root, slug);
          if (
            !cause &&
            intent?.targetStage === result.stage.id &&
            (intent.state === "uncertain" ||
              intent.state === "starting" ||
              (intent.scope && !approvalCurrent(intent)))
          )
            throw new CoreTextError({ code: "brief.retryChanged" });
          if (result.retrySource) {
            const source = history.find((s) => s.id === result.retrySource);
            if (!source) throw new CoreTextError({ code: "brief.retryChanged" });
            verifyRetrySource(root, source);
          }
        }
      } catch (error) {
        state.releaseOwnership?.();
        return context.json(coreTextWire({ reason: errorText(error) }), 409);
      }
      const streaming = !cause && context.req.header("accept") === "application/x-ndjson";
      const cancelSetup = () => {
        if (state.stopRequested || state.ending || state.suspending || state.startReady) return;
        state.setupCancellation?.abort(
          new CoreTextError({ code: "agent.preparationConnectionClosed" }),
        );
      };
      const requestSignal = cause ? new AbortController().signal : context.req.raw.signal;
      requestSignal.addEventListener("abort", cancelSetup, { once: true });
      if (requestSignal.aborted) cancelSetup();
      let send: (message: unknown) => void = () => {};
      function progress(event: AgentPreparationProgress) {
        send({ type: "preparation", stintId: state.id, progress: event });
      }
      active.set(state.id, state);
      const initialStage = result.stage;
      const initialBrief = result.brief;
      const initialAgent = agent;
      let logCreated = false;
      async function recordPreparationFailure(preparationError: unknown) {
        const reason =
          state.stopRequested && !(preparationError instanceof ProcessOwnershipError)
            ? coreText({ code: "agent.preparationCancelled" })
            : errorText(preparationError);
        const at = new Date().toISOString();
        const started: StintLogEntry = {
          type: "started",
          at,
          stint: {
            id: state.id,
            workItem: workItem.slug,
            stage: initialStage.id,
            ...(fixBrief
              ? {
                  kind: "fix" as const,
                  findingIds: readStartIntent(root, workItem.slug)?.findingIds,
                }
              : {}),
            ticket: localTicket ?? ticket?.number ?? null,
            ...baseline,
            ...(localTicket && ticketScope ? { ticketScope } : {}),
            agent: initialAgent.id,
            // Preparation runs in the project root before a work-item worktree exists.
            worktree: { path: root, branch: `stintwork/${workItem.slug}` },
            baseCommit: (
              await promisify(execFile)("git", ["rev-parse", "HEAD"], {
                cwd: root,
                encoding: "utf8",
              })
            ).stdout.trim(),
            brief: { ...initialBrief, agent: initialAgent.id },
            ...(cause
              ? {
                  cause: {
                    ...cause,
                    ...(body.modelFallback
                      ? { modelFallback: body.modelFallback, model: body.model }
                      : {}),
                  },
                }
              : {}),
          },
        };
        savePreparationFailure(started, reason);
      }
      const runStart = async () => {
        let prepared: () => void = () => {};
        state.preparation = new Promise<void>((resolvePreparation) => {
          prepared = resolvePreparation;
        });
        try {
          let preparationError: unknown;
          let preparedAgent: PreparedAgent | undefined;
          let selected: AgentSelection | PreparedAgent | undefined;
          const prepareOverride = options.prepareAgent;
          const cachedAgent = agent.id === "claude" || agent.id === "codex" ? agent.id : undefined;
          const prepareAgent =
            prepareOverride && cachedAgent
              ? (preparation: Omit<AgentPreparationOptions, "agent">) =>
                  prepareOverride({ ...preparation, agent: cachedAgent })
              : options.launchAgent
                ? undefined
                : agent.prepare;
          if (prepareAgent) {
            try {
              let firstPreparationOptions = true;
              selected = await prepareAgent({
                cwd: root,
                signal: state.setupCancellation?.signal,
                onConfigOptions: (configOptions) => {
                  catalog.record(
                    agent.id,
                    {
                      type: "other",
                      kind: "config_option_update",
                      update: { configOptions },
                    },
                    true,
                    firstPreparationOptions,
                  );
                  firstPreparationOptions = false;
                },
                onModelOptionsProbe: (model, configOptions) =>
                  catalog.record(agent.id, {
                    type: "other",
                    kind: "model_options_probe",
                    update: { model, configOptions },
                  }),
                onProgress: (event) => {
                  progress(event);
                  agent.availability = {
                    available: false,
                    canStart: true,
                    kind:
                      event.reason === "incompatible" || event.reason === "below-tested-range"
                        ? "incompatible"
                        : "not-prepared",
                    selection: event,
                    installedIdentity:
                      (event.source === "installed" ? event.executable?.identity : undefined) ??
                      agent.availability?.installedIdentity,
                  };
                },
                ...(streaming
                  ? {
                      beforePrepare: async (event, signal) => {
                        const key = preparationIdentity(event);
                        if (
                          confirmedSources.has(key) ||
                          isSourceConfirmed(
                            await readSourceConfirmations(confirmationDirectory),
                            event,
                          )
                        )
                          return;
                        return new Promise<void>((resolve, reject) => {
                          const abort = () => {
                            state.confirmSource = undefined;
                            reject(signal.reason);
                          };
                          if (signal.aborted) {
                            abort();
                            return;
                          }
                          signal.addEventListener("abort", abort, { once: true });
                          state.confirmSource = async () => {
                            signal.removeEventListener("abort", abort);
                            state.confirmSource = undefined;
                            confirmedSources.add(key);
                            resolve();
                          };
                          progress({ ...event, phase: "confirm" });
                        });
                      },
                    }
                  : confirmedPreparation || cause
                    ? {
                        beforePrepare: async (event) => {
                          if (
                            confirmedPreparation &&
                            preparationIdentity(event) ===
                              preparationIdentity(confirmedPreparation as AgentPreparationEvent)
                          ) {
                            return;
                          } else if (
                            !isSourceConfirmed(
                              await readSourceConfirmations(confirmationDirectory),
                              event,
                            )
                          ) {
                            throw new SourceConfirmationRequired();
                          }
                        },
                      }
                    : {}),
                beforeUseCached: async (event, signal) => {
                  const records = await readSourceConfirmations(confirmationDirectory);
                  if (
                    !records.some((record) => record.agent === event.agent) ||
                    isSourceConfirmed(records, event) ||
                    (confirmedPreparation &&
                      preparationIdentity(event) ===
                        preparationIdentity(confirmedPreparation as AgentPreparationEvent)) ||
                    confirmedSources.has(preparationIdentity(event))
                  )
                    return;
                  if (!streaming) throw new SourceConfirmationRequired();
                  await new Promise<void>((resolve, reject) => {
                    const abort = () => {
                      state.confirmSource = undefined;
                      reject(signal.reason);
                    };
                    if (signal.aborted) return abort();
                    signal.addEventListener("abort", abort, { once: true });
                    state.confirmSource = async () => {
                      signal.removeEventListener("abort", abort);
                      state.confirmSource = undefined;
                      confirmedSources.add(preparationIdentity(event));
                      resolve();
                    };
                    progress({ ...event, phase: "confirm" });
                  });
                },
              });
              if ("adapterEntry" in selected) {
                await recordSourceConfirmation(confirmationDirectory, {
                  ...selected,
                  phase: "selected",
                }).catch((error) => {
                  console.error("Failed to record agent source confirmation", error);
                });
              }
              if ("adapterEntry" in selected) preparedAgent = selected;
              agent.availability = {
                ...agent.availability,
                available: false,
                canStart: true,
                kind: "not-prepared",
                selection: selected,
              };
              progress({ ...selected, phase: "ready" });
            } catch (error) {
              const auth =
                !(error instanceof ProcessOwnershipError) &&
                (error instanceof AgentAuthenticationError ||
                  (error instanceof Error &&
                    (("code" in error && error.code === -32000) ||
                      /authentication required/i.test(error.message))))
                  ? new AgentAuthenticationError(agent)
                  : undefined;
              agent.availability = {
                ...agent.availability,
                available: false,
                canStart: true,
                kind:
                  error instanceof SourceConfirmationRequired
                    ? "not-prepared"
                    : auth
                      ? "login-required"
                      : state.stopRequested
                        ? "not-prepared"
                        : "preparation-failed",
                reason: auth ? auth.coreText : errorText(error),
                checkedAt: new Date().toISOString(),
              };
              send({ type: "availability", agent: agent.id, availability: agent.availability });
              refresh();
              preparationError = auth ?? error;
            }
          }
          preparationError ??= state.setupCancellation?.signal.aborted
            ? state.setupCancellation.signal.reason
            : undefined;
          if (preparationError) {
            throw preparationError;
          }
          if (selected?.source === "pending")
            throw new CoreTextError({ code: "agent.preparationSourceRequired" });
          state.setupCancellation?.signal.throwIfAborted();
          if (workItem.github) {
            const verified = await prepareStintBrief(
              readProjectFiles,
              workItem.slug,
              ticket?.number ?? null,
              root,
              registry,
              agent.id,
              result.brief.permissionLevel,
              githubSource,
              fixBrief,
            );
            state.setupCancellation?.signal.throwIfAborted();
            if (verified.reason) throw new CoreTextError(verified.reason);
          }
          state.setupCancellation?.signal.throwIfAborted();
          await yieldImmediate();
          state.setupCancellation?.signal.throwIfAborted();
          const project = readProjectFiles();
          const discoveryFailure = project.warnings.find(({ path }) => path === ".git");
          if (discoveryFailure) throw new Error(discoveryFailure.message);
          const firstWorktree = !project.worktreePaths.has(workItem.slug);
          if (resolution && firstWorktree)
            throw new CoreTextError({ code: "server.worktreeUnavailable" });
          state.setupCancellation?.signal.throwIfAborted();
          let worktree = await ensureWorktree(root, workItem.slug);
          worktree.path = realpathSync(worktree.path);
          if (closing) throw new CoreTextError({ code: "server.stopping" });
          try {
            await readProjectFiles.seed?.(workItem.slug);
            await readReviewEvidence?.seed?.(workItem.slug);
          } catch {
            // The normal refresh reports discovery or evidence errors if seeding fails.
          }
          // Once a worktree exists, commit inherited agents before observing cancellation.
          const workflowPath = `.scratch/${workItem.slug}/workflow.yaml`;
          const workflowIndex =
            !workItem.github &&
            (firstWorktree ||
              !workItem.stints.some((entry) => entry.status !== "preparation-failed"))
              ? await assertWorkflowUnchanged(worktree.path, workflowPath)
              : "";
          const workflowFile = join(worktree.path, workflowPath);
          let inheritedAgents = false;
          if (firstWorktree && !workItem.github) {
            for (const stage of result.workflows[workItem.workflow].stages) {
              const choice = workItem.stages[stage.id]?.agent;
              if (
                typeof choice === "string" &&
                writeStageAgentWorkflow(worktree.path, workItem, stage.id, choice)
              )
                inheritedAgents = true;
            }
          }
          const inheritedBytes = inheritedAgents ? readFileSync(workflowFile) : undefined;
          let prepared: Awaited<ReturnType<typeof prepareStintBrief>>;
          try {
            prepared = await prepareStintBrief(
              readProjectFiles,
              workItem.slug,
              localTicket ?? ticket?.number ?? null,
              root,
              registry,
              agent.id,
              result.brief.permissionLevel,
              githubSource,
              fixBrief,
              state.id,
              resolution?.stintId,
              cause?.reReview,
            );
            if (prepared.reason) throw new CoreTextError(prepared.reason);
          } catch (error) {
            if (inheritedBytes) {
              try {
                await assertWorkflowUnchanged(worktree.path, workflowPath, {
                  indexEntry: workflowIndex,
                  bytes: inheritedBytes,
                });
                await commitStintworkSetup(worktree.path, workItem.slug, [workflowPath]);
              } catch {
                // Preserve developer changes and report the original brief failure.
              }
            }
            throw error;
          }
          const { stage } = prepared;
          let brief = {
            ...prepared.brief,
            language: initialBrief.language,
            prompt: prepared.brief.prompt.replace(
              languageInstruction(prepared.brief.language),
              languageInstruction(initialBrief.language),
            ),
            agent: agent.id,
          };
          const id = state.id;
          const logs = prepareLogs(root);
          const setupMessages: CoreText[] = [];
          const setupFiles: string[] = [];
          if (inheritedAgents) setupFiles.push(`.scratch/${workItem.slug}/workflow.yaml`);
          let setupError: unknown;
          let setupFailed = false;
          let recheckingWorkflow = false;
          try {
            ensureLocalIgnore(worktree.path);
            if (workItem.github && githubSource) {
              const github = githubSource.getGithub();
              const item = github?.items.find((entry) => entry.number === workItem.github?.number);
              if (!github || !item) throw new CoreTextError({ code: "gate.identityAmbiguous" });
              await saveGithubWorkflow(worktree.path, github, item, workItem.workflow, stage.id);
            }
            if (
              !workItem.github &&
              (inheritedAgents ||
                ((firstWorktree ||
                  !workItem.stints.some((entry) => entry.status !== "preparation-failed")) &&
                  typeof prepared.workItem.stages[stage.id]?.agent !== "string"))
            ) {
              recheckingWorkflow = true;
              await assertWorkflowUnchanged(
                worktree.path,
                workflowPath,
                inheritedBytes ? { indexEntry: workflowIndex, bytes: inheritedBytes } : undefined,
              );
              recheckingWorkflow = false;
            }
            if (
              !workItem.github &&
              (firstWorktree ||
                !workItem.stints.some((entry) => entry.status !== "preparation-failed")) &&
              typeof prepared.workItem.stages[stage.id]?.agent !== "string" &&
              writeFirstStintWorkflow(worktree.path, workItem, stage.id, agent.id)
            ) {
              setupFiles.push(`.scratch/${workItem.slug}/workflow.yaml`);
              setupMessages.push(
                coreText({ code: "stream.wroteWorkflow", params: { agent: agent.displayName } }),
              );
            }
            await commitStintworkSetup(worktree.path, workItem.slug, setupFiles);
          } catch (error) {
            if (recheckingWorkflow) throw error;
            setupFailed = true;
            setupError = error;
          }
          state.setupCancellation?.signal.throwIfAborted();
          let baseCommit = (
            await promisify(execFile)("git", ["rev-parse", "HEAD"], {
              cwd: worktree.path,
              encoding: "utf8",
            })
          ).stdout.trim();
          state.setupCancellation?.signal.throwIfAborted();
          try {
            await readProjectFiles.seed?.(workItem.slug);
            state.setupCancellation?.signal.throwIfAborted();
            await readReviewEvidence?.seed?.(workItem.slug);
          } catch {
            state.setupCancellation?.signal.throwIfAborted();
            // Fall back to the normal synchronous discovery and evidence reads.
          }
          state.setupCancellation?.signal.throwIfAborted();
          if (stage.gate === "evidence" && !setupFailed && !resolution) {
            const review = await prepareStintBrief(
              readProjectFiles,
              workItem.slug,
              ticket?.number ?? null,
              root,
              registry,
              agent.id,
              brief.permissionLevel,
              githubSource,
              fixBrief,
              undefined,
              undefined,
              cause?.reReview,
            );
            if (review.reason) throw new CoreTextError(review.reason);
            brief = {
              ...review.brief,
              language: initialBrief.language,
              prompt: review.brief.prompt.replace(
                languageInstruction(review.brief.language),
                languageInstruction(initialBrief.language),
              ),
              agent: agent.id,
            };
          }
          state.setupCancellation?.signal.throwIfAborted();
          if (cause && !resolution) {
            const authorized = readStartIntent(root, workItem.slug);
            if (
              authorized?.state !== "starting" ||
              authorized.attempts.at(-1)?.id !== id ||
              authorized.targetStage !== stage.id ||
              authorized.cause.stage !== cause.stage ||
              authorized.cause.commit !== cause.commit ||
              !approvalCurrent(authorized)
            )
              throw new Error("approval-stale");
          }
          if (localTicket && !resolution) {
            state.briefBlockers = prepared.ticket?.blockedBy;
            checkTicketStart(workItem.slug, localTicket, stage.id, state.briefBlockers);
          }
          const itemTree = worktree;
          if (ticket && !workItem.github && stage.column === "implement") {
            const target = prepared.ticketWorktree;
            if (!target) throw new CoreTextError({ code: "server.worktreeUnavailable" });
            if (!setupFailed) {
              // A resolved Markdown row can survive a rewrite that dropped its ticket commits.
              const effective = ticketsForSelection(
                prepared.workItem,
                stage.id,
                prepared.workflows,
              );
              const attempts = ticketAttempts(
                stageHistory(prepared.workItem, prepared.workflows),
                stage.id,
              );
              for (const number of prepared.ticket?.blockedBy ?? []) {
                const blocker = attempts.get(number);
                if (!effective.some((t) => t.number === number && t.resolved))
                  throw new CoreTextError({ code: "brief.ticketNotReady" });
                if (!blocker) continue;
                if (blocker.ticketMerge?.state !== "verified" || !blocker.checkpointCommit)
                  throw new CoreTextError({ code: "brief.ticketNotReady" });
                try {
                  await promisify(execFile)(
                    "git",
                    ["merge-base", "--is-ancestor", blocker.checkpointCommit, baseCommit],
                    { cwd: itemTree.path },
                  );
                } catch {
                  throw new CoreTextError({ code: "brief.ticketNotReady" });
                }
              }
              baseCommit = await withRepoLock(root, () =>
                createTicketWorktree(itemTree, target, baseCommit),
              );
              ensureLocalIgnore(target.path);
            }
            worktree = target;
          }
          if (cause?.mergeConflicts && !setupFailed)
            await beginConflictMerge(worktree.path, cause.mergeConflicts.mainCommit);
          const path = join(logs.directory, `${id}.jsonl`);
          const started: StintLogEntry = {
            type: "started",
            at: new Date().toISOString(),
            stint: {
              id,
              workItem: workItem.slug,
              stage: stage.id,
              ...(fixBrief
                ? {
                    kind: "fix" as const,
                    findingIds: readStartIntent(root, workItem.slug)?.findingIds,
                  }
                : {}),
              ticket: localTicket ?? ticket?.number ?? null,
              ...baseline,
              ...(localTicket && ticketScope ? { ticketScope } : {}),
              agent: agent.id,
              worktree,
              baseCommit,
              brief,
              ...(cause
                ? {
                    cause: {
                      ...cause,
                      ...(body.modelFallback
                        ? { modelFallback: body.modelFallback, model: body.model }
                        : {}),
                    },
                  }
                : {}),
              conversational: state.conversational,
            },
          };
          writeFileSync(path, `${JSON.stringify(coreTextWire(started))}\n`, { flag: "wx" });
          logCreated = true;
          if (
            !cause &&
            explicitSettings.has("permissionLevel") &&
            isPermissionLevel(body.permissionLevel) &&
            readWorkItemPermission(root, workItem.slug) === permissionAtStart
          )
            setWorkItemPermission(workItem.slug, body.permissionLevel);
          if (!cause) {
            const previous = readStartIntent(root, workItem.slug);
            if (
              previous &&
              previous.targetStage === stage.id &&
              (!localTicket || !previous.ticket || previous.ticket === localTicket) &&
              (previous.state === "blocked" || previous.state === "failed")
            ) {
              writeStartIntent(
                root,
                transitionStartIntent(previous, { type: "superseded", stintId: id }),
              );
            }
          }
          activeStintIds.add(id);
          let sequence = 1;
          broadcast(
            coreTextWire({
              type: "stint",
              stintId: id,
              workItem: workItem.slug,
              sequence,
              entry: started,
            }) as StintLiveMessage,
          );
          for (const setting of ["model", "reasoning_effort", "speed"] as const) {
            const value = (body as Record<string, unknown>)[setting];
            if (typeof value !== "string") continue;
            const entry: StintLogEntry = {
              type: "event",
              at: new Date().toISOString(),
              event: {
                type: "other",
                kind: "settings_requested",
                update: {
                  setting,
                  value,
                  source:
                    cause?.create &&
                    readStartIntent(root, slug)?.creationChoice?.[setting] !== undefined
                      ? "manual"
                      : cause || !explicitSettings.has(setting)
                        ? "start"
                        : "manual",
                },
              },
            };
            appendStintLog(path, entry);
            broadcast({
              type: "stint",
              stintId: id,
              workItem: workItem.slug,
              sequence: ++sequence,
              entry,
            });
          }
          await yieldImmediate();
          refresh([path, workflowFile]);
          const reason = await runStint(
            started,
            state,
            agent,
            stage.gate === "evidence" && !fixBrief && !resolution,
            sequence,
            {
              preparedAgent,
              selected,
              beforeLaunch: async (append) => {
                let setupMessage = 0;
                const progress = (text: CoreText) =>
                  append({
                    type: "event",
                    at: new Date().toISOString(),
                    event: {
                      type: "message",
                      id: `setup-${++setupMessage}`,
                      ...coreTextFields("text", text),
                    },
                  });
                for (const text of setupMessages) progress(text);
                if (setupFailed) throw setupError;
                if (resolution) return;
                let retryHead: string | undefined;
                let promptSuffix: string | undefined;
                if (prepared.retrySource) {
                  const source = readStint(stintFiles, prepared.retrySource);
                  if (
                    !source ||
                    source.workItem !== slug ||
                    source.ticket !== localTicket ||
                    source.stage !== stage.id ||
                    source.status === "running" ||
                    source.ticketMerge
                  )
                    throw new CoreTextError({ code: "brief.ticketNotReady" });
                  const tip = verifyRetrySource(root, source);
                  const conflicts = await promisify(execFile)(
                    "git",
                    ["merge-tree", "--write-tree", baseCommit, tip],
                    { cwd: worktree.path, maxBuffer: 16 * 1024 * 1024 },
                  ).then(
                    () => false,
                    (error: { code?: number }) => {
                      if (error.code === 1) return true;
                      throw error;
                    },
                  );
                  if (conflicts) {
                    const merge = await beginConflictMerge(worktree.path, tip);
                    if (!merge || merge.unresolved.length === 0)
                      throw new Error("Cannot open retry conflict merge.");
                    append({
                      type: "ticket_retry_conflict",
                      at: new Date().toISOString(),
                      tip,
                      paths: merge.unresolved,
                    });
                    promptSuffix = retryConflictPrompt(tip, baseCommit, merge.unresolved);
                  } else {
                    retryHead = await mergeTicket(worktree, source.worktree, tip, baseCommit);
                    append({
                      type: "ticket_retry_merged",
                      at: new Date().toISOString(),
                      commit: retryHead,
                    });
                  }
                }
                const previous = workItem.stints.find(
                  (entry) =>
                    entry.status !== "preparation-failed" || entry.dependencySetupStarted !== false,
                );
                state.setupCancellation?.signal.throwIfAborted();
                state.dependencySetupStarted = true;
                await installWorktreeDependencies(
                  worktree.path,
                  progress,
                  !!previous &&
                    (["failed", "interrupted", "stopped"].includes(previous.status) ||
                      (previous.status === "preparation-failed" &&
                        previous.dependencySetupStarted === true)),
                  state.setupCancellation?.signal,
                );
                if (closing) throw new CoreTextError({ code: "server.stopping" });
                if (worktree !== itemTree) {
                  await ticketBase(itemTree, baseCommit);
                  await assertBranch(worktree.path, worktree.branch, retryHead ?? baseCommit);
                }
                if (cause) {
                  const authorized = readStartIntent(root, workItem.slug);
                  if (
                    authorized?.state !== "starting" ||
                    authorized.attempts.at(-1)?.id !== id ||
                    authorized.targetStage !== stage.id ||
                    authorized.cause.stage !== cause.stage ||
                    authorized.cause.commit !== cause.commit ||
                    !approvalCurrent(authorized)
                  )
                    throw new Error("approval-stale");
                }
                return promptSuffix;
              },
              send,
            },
          );
          if (reason) return context.json(coreTextWire({ reason }), 503);
          return context.json(coreTextWire({ stint: foldStintLog([started]) }), 201);
        } catch (error) {
          if (!logCreated && !(error instanceof SourceConfirmationRequired)) {
            try {
              await recordPreparationFailure(error);
            } catch (recordError) {
              console.error("Could not record preparation failure:", recordError);
            }
          }
          state.releaseOwnership?.();
          state.releaseOwnership = undefined;
          active.delete(state.id);
          if (localTicket) {
            conflicts.placeFreed(slug);
            fillTicketPlaces(slug);
          }
          return context.json(
            coreTextWire({
              reason:
                state.stopRequested && !(error instanceof ProcessOwnershipError)
                  ? coreText({ code: "agent.preparationCancelled" })
                  : errorText(error),
            }),
            503,
          );
        } finally {
          requestSignal.removeEventListener("abort", cancelSetup);
          prepared();
        }
      };
      if (!streaming) return await runStart();
      context.header("Content-Type", "application/x-ndjson");
      context.header("Cache-Control", "no-store");
      return await stream(context, async (output) => {
        send = (message) => {
          void output.write(`${JSON.stringify(coreTextWire(message))}\n`).catch(() => {});
        };
        output.onAbort(cancelSetup);
        send({ type: "starting", stintId: state.id });
        const response = await runStart();
        await output.write(
          `${JSON.stringify({ type: "result", status: response.status, body: await response.json() })}\n`,
        );
      });
    } catch (error) {
      return context.json(coreTextWire({ reason: errorText(error) }), 503);
    } finally {
      if (githubStart) workflowWrites.delete(slug);
    }
  }

  function verifyRecoveryWorktree(
    stint: Pick<
      Stint,
      "id" | "workItem" | "stage" | "ticket" | "worktree" | "baseCommit" | "cause"
    >,
    finalizing = false,
  ) {
    if (
      finalizing &&
      /^github-[1-9]\d*$/.test(stint.workItem) &&
      githubSource?.getSnapshot().setup.tracker === "github-issues"
    )
      return verifyStintWorktree(root, stint);
    const project = resolveProjectSnapshot(readProjectFiles(), githubSource?.getSnapshot);
    const workItem = project.workItems.find((item) => item.slug === stint.workItem);
    if (
      !workItem ||
      workItem.merged ||
      workItem.stage !== stint.stage ||
      workItem.stints.find(
        (entry) =>
          entry.status !== "preparation-failed" &&
          (!(stint.cause?.ticketResolution || isTicketWorktree(stint.worktree)) ||
            entry.ticket === stint.ticket),
      )?.id !== stint.id ||
      !project.workflows[workItem.workflow]?.stages.some((stage) => stage.id === stint.stage) ||
      (stint.ticket !== null && !workItem.tickets.some((ticket) => ticket.number === stint.ticket))
    )
      throw new Error("The recorded work item/stage is no longer current.");
    return verifyStintWorktree(root, stint);
  }
  function recover(
    stint: Stint,
    entries: StintLogEntry[],
    warn: (warning: Warning) => unknown,
    valid: boolean,
    path: string,
    waitForDetail?: (signal: AbortSignal) => Promise<void>,
  ) {
    const warning = (message: string) =>
      warn({
        path,
        ...coreTextFields(
          "message",
          coreText({ code: "recovery.blocked", params: { detail: message } }),
        ),
      });
    const localTicket =
      valid &&
      stint.ticket &&
      !githubWorkItem(stint.workItem) &&
      (stint.cause?.ticketResolution || isTicketWorktree(stint.worktree, stint.workItem))
        ? stint.ticket
        : undefined;
    if (!availablePlace(stint.workItem, localTicket)) {
      for (const previous of active.values()) {
        if (previous.workItem !== stint.workItem) continue;
        previous.recoveryBlocked = true;
        previous.cleanupReason = undefined;
        previous.startupCleanupBlocked = false;
        previous.retryCleanup = undefined;
        previous.retryRecovery = undefined;
      }
      warning(
        "Multiple unfinished stints name this work item. Resolve the conflicting logs before restarting Stintwork.",
      );
      return;
    }
    // Every candidate, including fallback/blocked logs, reserves before asynchronous work.
    const setupCancellation = new AbortController();
    const state: ActiveStint = {
      id: stint.id,
      workItem: stint.workItem,
      localTicket,
      setupCancellation,
      conversational: stint.conversational,
    };
    state.suspend = () => {
      if (
        state.stopRequested ||
        stint.recovery?.stopRequestedAt ||
        stint.recovery?.progress?.phase === "finalization"
      )
        return;
      state.suspending = true;
      return Promise.resolve();
    };
    let recoverySequence = entries.length;
    const appendRecovery = (entry: StintLogEntry) => {
      appendStintLog(join(root, path), entry);
      broadcast({
        type: "stint",
        stintId: stint.id,
        workItem: stint.workItem,
        sequence: ++recoverySequence,
        entry,
      });
    };
    state.recordStop = () => {
      if (state.stopRecorded) return;
      appendRecovery({
        type: "recovery",
        version: 1,
        at: new Date().toISOString(),
        kind: "stop_requested",
      });
      state.stopRecorded = true;
    };
    active.set(state.id, state);
    if (activeStintIds.has(stint.id)) {
      state.recoveryBlocked = true;
      warning(
        "Cannot recover a stint owned by another live server. Stop that server before restarting recovery.",
      );
      return;
    }
    try {
      state.releaseOwnership = claimOwner(stint.workItem, !!localTicket);
    } catch (error) {
      state.recoveryBlocked = true;
      warning(
        `Could not recover stint: ${String(error)}. Repair the ownership/log storage and restart Stintwork.`,
      );
      return;
    }
    const recovery = stint.recovery ?? { version: 1 as const };
    // Snapshot/history project saved bindings as reconnecting until a local callback exists.
    // The single durable resuming marker follows writer cleanup below.
    const agent = registry.get(stint.agent);
    let reason: string | undefined;
    let attemptId: string | undefined;
    let sessionId: string | undefined;
    let sessionAttemptId: string | undefined;
    const attempts = new Set<string>();
    let cleanedThrough = -1;
    let attemptIndex = -1;
    const cleanedAttempts = new Set<number>();
    let launches = 0;
    let starts = 0;
    let previousPhase = -1;
    for (const [index, entry] of entries.entries()) {
      if (entry.type === "started") starts++;
      if (entry.type !== "recovery") continue;
      if (entry.kind === "launch" && ++launches > 1) reason = "Ambiguous recovery launch history.";
      if (entry.kind === "attempt") {
        if (attempts.has(entry.attempt.id)) reason = "Ambiguous recovery attempt history.";
        attempts.add(entry.attempt.id);
        attemptId = entry.attempt.id;
        attemptIndex = index;
      }
      if (entry.kind === "cleanup") {
        if (entry.attemptId === attemptId) cleanedAttempts.add(attemptIndex);
        else reason = "Ambiguous recovery cleanup history.";
      }
      if (entry.kind === "resume" && entry.state === "suspended") cleanedThrough = index;
      if (entry.kind === "resume" && entry.state === "fallback")
        reason ??= entry.reason ?? "Recovery previously failed.";
      if (entry.kind === "session") {
        if (entry.attemptId !== attemptId || (sessionId && sessionId !== entry.sessionId))
          reason = "Ambiguous recovery session history.";
        sessionId = entry.sessionId;
        sessionAttemptId = entry.attemptId;
      }
      if (entry.kind === "phase") {
        const phase = ["work", "waiting", "handoff", "findings", "finalization"].indexOf(
          entry.progress.phase,
        );
        if (entry.progress.phase === "work" && previousPhase === 1) previousPhase = 0;
        if (entry.attemptId !== attemptId || phase < previousPhase)
          reason = "Ambiguous recovery phase history.";
        previousPhase = phase;
      }
    }
    if (
      !stint.conversational &&
      entries.some(
        (entry) =>
          entry.type === "recovery" && entry.kind === "phase" && entry.progress.phase === "waiting",
      )
    )
      reason = "Legacy conversational stint recovery lacks launch metadata.";
    if (starts !== 1) reason = "Ambiguous stint start history.";
    if (path !== `.stintwork/local/stints/${stint.id}.jsonl`)
      reason = "The stint ID does not match its log filename.";
    if (!valid) reason = "Invalid or torn recovery log; readable history has been preserved.";
    if (stint.agent === "grok")
      reason = "Grok Build is experimental; restart recovery uses a checkpoint and a new stint.";
    else if (stint.agent === "antigravity")
      reason =
        "Antigravity CLI is experimental; restart recovery uses a checkpoint and a new stint.";
    else if (
      !reason &&
      recovery.state !== "fallback" &&
      recovery.progress?.phase !== "finalization" &&
      !recovery.stopRequestedAt
    ) {
      if (!recovery.launch || !recovery.sessionId || !recovery.attempt || !recovery.progress)
        reason = "Missing recovery metadata (legacy or incomplete stint log).";
      else if (
        recovery.launch.agent !== stint.agent ||
        sessionId !== recovery.sessionId ||
        sessionAttemptId !== recovery.attempt.id
      )
        reason = "The recorded recovery session or agent does not match this stint.";
      else if (!agent?.verifyRecovery) reason = "The recorded agent has no recovery verifier.";
    }
    const started = entries.find((entry) => entry.type === "started");
    if (!started) return;
    const detailReady =
      recovery.stopRequestedAt || recovery.progress?.phase === "finalization"
        ? undefined
        : waitForDetail?.(setupCancellation.signal);
    activeStintIds.add(stint.id);
    state.ownsRecoveryReservation = true;
    let clearCleanupWarning: (() => void) | undefined;
    const continueRecovery = async (checked?: () => void) => {
      if (state.recoveryBlocked || state.suspending || closing) {
        checked?.();
        return;
      }
      // Completed suspension proves cleanup of every preceding attempt, even if later
      // startup or invalid session metadata prevents resume. Later attempts need their own proof.
      const uncleanedAttempts = entries.filter(
        (entry, index): entry is Extract<StintLogEntry, { kind: "attempt" }> =>
          index > cleanedThrough &&
          !cleanedAttempts.has(index) &&
          entry.type === "recovery" &&
          entry.kind === "attempt",
      );
      try {
        for (const entry of uncleanedAttempts)
          await stopStintProcesses(
            entry.attempt,
            false,
            undefined,
            undefined,
            stint.worktree.path,
            options.recoveryProcessScan,
          );
      } catch (error) {
        if (closing || state.suspending || state.recoveryBlocked) return;
        state.recoveryBlocked = true;
        state.cleanupReason = errorText(error).text;
        state.startupCleanupBlocked = stint.ticket === null;
        clearCleanupWarning?.();
        const clear = warning(state.cleanupReason);
        clearCleanupWarning = typeof clear === "function" ? (clear as () => void) : undefined;
        state.retryRecovery = async () => {
          if (closing) throw new Error("Server is stopping.");
          state.recoveryBlocked = false;
          await new Promise<void>((resolve) => {
            state.preparation = startRecovery(resolve);
          });
        };
        refresh();
        checked?.();
        return;
      }
      if (closing || state.suspending || state.recoveryBlocked) {
        checked?.();
        return;
      }
      clearCleanupWarning?.();
      clearCleanupWarning = undefined;
      state.cleanupReason = undefined;
      state.startupCleanupBlocked = false;
      state.retryRecovery = undefined;
      // Old attempts can be proven absent without being eligible to resume implementation.
      // Preserve a saved genuine ending: it only needs its existing finalization.
      if (
        recovery.progress?.phase !== "finalization" &&
        uncleanedAttempts.some(
          ({ attempt }) =>
            !attempt.identity ||
            !attempt.owner.identity ||
            !attempt.processGroup ||
            attempt.marker === null,
        )
      ) {
        reason ??=
          "Missing process ownership metadata in the recorded attempt; restart recovery uses a checkpoint and a new stint.";
        // Persist fallback intent before cleanup proof can make a later startup skip this branch.
        appendRecovery({
          type: "recovery",
          version: 1,
          at: new Date().toISOString(),
          kind: "resume",
          state: "fallback",
          reason,
        });
      }
      // Make startup cleanup durable too, before another attempt can start or the server can crash.
      if (uncleanedAttempts.length)
        appendRecovery({
          type: "recovery",
          version: 1,
          at: new Date().toISOString(),
          kind: "resume",
          state: "suspended",
        });
      checked?.();
      await detailReady;
      if (recoveringRounds.has(stint.workItem)) await recoveringRounds.get(stint.workItem);
      if (closing || state.suspending || state.recoveryBlocked || blockedRounds.has(stint.workItem))
        return;
      if (
        hasRestoreHold(root, stint.workItem) ||
        readProjectFiles.missingWorktree?.(stint.workItem)
      ) {
        state.recoveryBlocked = true;
        const clear = warning("Recovery is paused after worktree restoration.");
        state.retryRecovery = async () => {
          if (closing) throw new Error("Server is stopping.");
          if (typeof clear === "function") clear();
          state.recoveryBlocked = false;
          await new Promise<void>((resolve) => {
            state.preparation = startRecovery(resolve);
          });
        };
        refresh();
        return;
      }
      if (
        !state.stopRequested &&
        !recovery.stopRequestedAt &&
        recovery.progress?.phase !== "finalization" &&
        !reason &&
        recovery.state !== "fallback"
      ) {
        try {
          verifyRecoveryWorktree(stint);
        } catch (error) {
          reason = errorText(error).text;
        }
      }
      const replies = reconstructReplies(entries, recovery.progress);
      state.queue = replies.queued;
      state.accepted = new Map(
        stint.events
          .filter((event) => event.type === "developer_message")
          .map((event) => [event.id, event.text]),
      );
      for (const id of replies.uncertain)
        appendRecovery({
          type: "event",
          at: new Date().toISOString(),
          event: { type: "reply_delivery", id, delivery: "uncertain" },
        });
      if (recovery.interruptRequestedAt && recovery.progress && recovery.attempt) {
        appendRecovery({ type: "interrupted", at: new Date().toISOString() });
        appendRecovery({
          type: "recovery",
          version: 1,
          at: new Date().toISOString(),
          kind: "phase",
          attemptId: recovery.attempt.id,
          progress: { phase: "waiting" },
        });
        appendRecovery({
          type: "event",
          at: new Date().toISOString(),
          event: { type: "conversation_state", state: "waiting" },
        });
        recovery.progress = { ...recovery.progress, phase: "waiting", reply: undefined };
        recovery.interruptRequestedAt = undefined;
      }
      const entry: StintLogEntry = {
        type: "recovery",
        version: 1,
        at: new Date().toISOString(),
        kind: "resume",
        state: recovery.state === "fallback" ? "fallback" : "resuming",
        ...(recovery.reason ? { reason: recovery.reason } : {}),
      };
      ensureLocalIgnore(root);
      appendRecovery(entry);
      refresh();
      const project = resolveProjectSnapshot(readProjectFiles(), githubSource?.getSnapshot);
      const workItem = project.workItems.find((item) => item.slug === stint.workItem);
      const evidence =
        stint.kind !== "fix" &&
        !!workItem &&
        project.workflows[workItem.workflow]?.stages.find((stage) => stage.id === stint.stage)
          ?.gate === "evidence";
      await runStint(started, state, agent, evidence, recoverySequence, {
        recovery,
        savedPermissions: pendingStintPermissions({
          ...stint,
          recovery: { ...recovery, state: "resuming" },
        }),
        fallbackReason: reason,
        logPath: join(root, path),
      });
    };
    const startRecovery = (checked?: () => void) =>
      Promise.resolve()
        .then(() => continueRecovery(checked))
        .catch((error: unknown) => {
          // Shutdown must still cancel an agent that recovery already started.
          if (!state.handle) state.recoveryBlocked = true;
          state.retryRecovery = undefined;
          state.startupCleanupBlocked = false;
          state.cleanupReason = undefined;
          console.error("Could not recover stint:", stint.id, error);
          warning(
            `Could not recover stint: ${String(error)}. Repair the log storage and restart Stintwork.`,
          );
          refresh();
        })
        // Every early return, including shutdown, must release a waiting retry request.
        .finally(() => checked?.());
    state.cleanupChecked = new Promise<void>((resolve) => {
      state.preparation = startRecovery(resolve);
    });
  }
  return Object.assign(
    async () => {
      closing = true;
      // Stop timers immediately, without delaying cancellation of a launcher
      // still opening its first session. Drain in-flight Git checks before exit.
      await Promise.all([
        conflicts.stop(),
        ...recoveringRounds.values(),
        ...[...active.values()].map(async (state) => {
          const suspension = state.suspend?.();
          // Close bindings only after the launcher has synchronously disabled permission logging.
          if (state.suspending) {
            clearQuestions(state.id);
            permissions.clear(state.id);
          }
          state.setupCancellation?.abort();
          await suspension;
          if (!state.suspending && !state.recoveryBlocked) await state.handle?.cancel();
          await state.preparation;
          await state.completion;
          state.releaseOwnership?.();
          state.releaseOwnership = undefined;
          if (state.id && (state.handle || state.ownsRecoveryReservation))
            activeStintIds.delete(state.id);
        }),
      ]);
      await conflicts.drainStarts();
      await Promise.allSettled(startingIntents.values());
      clearQuestions();
      permissions.clear();
    },
    {
      agentForModel,
      refreshForApproval: refresh,
      isActive: (slug: string) => hasActive(slug) || workflowWrites.has(slug),
      isClosingStage: (slug: string) => closingStages.has(slug),
      hasCleanupBlock: (slug: string) => !!activeFor(slug)?.startupCleanupBlocked,
      workflowWrites,
      hasPermissionBinding: permissions.has,
      hasQuestionBinding: (stintId: string, requestId: string) =>
        questions.get(stintId)?.has(requestId) ?? false,
      recover,
      recoverTicketRounds,
      recoverNextStarts,
      startCreation: ({
        slug,
        stage,
        agent,
        startId,
        model,
        reasoning_effort,
        speed,
        permissionLevel,
      }: {
        slug: string;
        stage: WorkflowStage;
        agent: string;
        startId: string;
        model?: string;
        reasoning_effort?: string;
        speed?: string;
        permissionLevel?: PermissionLevel;
      }) => {
        const selected = { model, reasoning_effort, speed };
        const entry = catalog.entries[agent];
        if (!registry.has(agent)) throw new InvalidCreationStart("Agent is not registered");
        const project = readProjectFiles();
        const snapshot = resolveProjectSnapshot(project, githubSource?.getSnapshot);
        if (!stage.skill) return null;
        const history = indexStints(project.files);
        if (history.warnings.length) throw new Error("Stint history unavailable");
        const settings = nextStartSettings(
          [],
          history.stints,
          agent,
          snapshot.permissionLevel ?? defaultPermissionLevel,
          entry?.options,
        );
        for (const setting of ["model", "reasoning_effort", "speed"] as const) {
          const value = selected[setting];
          if (value === undefined) continue;
          const selectedModel = model ?? settings.model;
          const option =
            setting === "reasoning_effort" && selectedModel
              ? (entry?.effortsByModel[selectedModel] ??
                (entry && settingOption(entry.options, setting)))
              : entry && settingOption(entry.options, setting);
          if (!option?.options.some((item) => item.value === value))
            throw new InvalidCreationStart(`Invalid ${setting}`);
        }
        const release = reserveStintWorkItem(prepareLogs(root, "stint-owners").directory, slug);
        try {
          if (readStartIntent(root, slug)) throw new Error("Start already pending");
          const commit = execFileSync("git", ["rev-parse", "HEAD"], {
            cwd: root,
            encoding: "utf8",
          }).trim();
          const intent: StartIntent = {
            workItem: slug,
            cause: { create: true, stage: stage.id, commit },
            targetStage: stage.id,
            agent,
            startId,
            creationChoice: { model, reasoning_effort, speed, permissionLevel },
            settings: {
              ...settings,
              ...(permissionLevel ? { permissionLevel } : {}),
              ...(model ? { model, modelFallback: undefined } : {}),
              ...(reasoning_effort ? { reasoning_effort } : {}),
              ...(speed ? { speed } : {}),
            },
            state: "close-pending",
            attempts: [],
          };
          writeStartIntent(root, intent);
          return (createdCommit?: string) => {
            if (!createdCommit) {
              try {
                removeStartIntent(root, slug);
              } finally {
                release();
              }
              return null;
            }
            release();
            const ready = transitionStartIntent(
              { ...intent, cause: { ...intent.cause, commit: createdCommit } },
              { type: "approved" },
            );
            return reserveAndDispatch(ready, "close-pending");
          };
        } catch (error) {
          release();
          throw error;
        }
      },
    },
  );
}
