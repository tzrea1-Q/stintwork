// SPDX-License-Identifier: Apache-2.0

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  CreateElicitationRequest,
  CreateElicitationResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import {
  type AgentProfile,
  CoreTextError,
  coreText,
  type PermissionLevel,
  permissionPaths,
  permissionPlan,
  permissionPolicy,
  type ReviewFinding,
  type StintEvent,
  type StintLogEvent,
  type StintPhase,
  type StintProcessAttempt,
  type StintProgress,
  type StintSetting,
  type StintSettings,
  settingOption,
  stageCloseInstruction,
} from "@stintwork/core";
import { type PreparedAgent, preparedAgentEnvironment } from "./adapter-cache.js";
import { adapterEntry } from "./adapter-entry.js";
import {
  type AfterTurnRequest,
  collectAfterTurnRequests,
  joinAfterTurnMessages,
} from "./after-turn.js";
import { AgentAuthenticationError } from "./authentication.js";
import { type AgentHandoff, handoffRequest } from "./handoff.js";
import { createPermissionForwarding } from "./permission-forwarding.js";
import { ProcessOwnershipError, processIdentity, stopStintProcesses } from "./process-ownership.js";
import { codexProfile } from "./profiles.js";
import { toAcpReadable } from "./stdio.js";
import { normalizeStintUpdate } from "./stint-events.js";

export {
  ProcessOwnershipError,
  processIdentity,
  stopStintProcesses,
  systemProcesses,
} from "./process-ownership.js";

import { findExecutable } from "./executable.js";

export {
  type AgentPreparationEvent,
  type AgentPreparationOptions,
  type AgentSourceReason,
  agentCacheDirectory,
  inspectInstalledAgent,
  type PreparedAgent,
  prepareAgent,
  preparedAgentEnvironment,
  verifyRecordedAgent,
} from "./adapter-cache.js";
export { adapterHost, adapterPins } from "./adapter-profiles.js";
export type { AfterTurnRequest } from "./after-turn.js";
export { createAntigravityAgent } from "./antigravity.js";
export { AgentAuthenticationError } from "./authentication.js";
export { createClaudeCodeAgent } from "./claude-code.js";
export { createCodexAgent } from "./codex.js";
export { selectAgentSource } from "./executable.js";
export {
  findingsFormat,
  findingsRequest,
  parseFindings,
  reReviewFindingsFormat,
  reReviewFindingsRequest,
} from "./findings.js";
export { createGrokAgent } from "./grok.js";
export { handoffRequest } from "./handoff.js";
export { prepareAgentForStint } from "./prepare-agent.js";
export { antigravityProfile, claudeProfile, grokProfile } from "./profiles.js";
export {
  type AgentRegistry,
  createAgentRegistry,
  describeAgents,
  type RegisteredAgent,
  refreshAgentAvailability,
} from "./registry.js";

export type AgentStintOptions = {
  attemptId?: string;
  preparedAgent?: PreparedAgent;
  nativeExecutable?: string;
  env?: NodeJS.ProcessEnv;
  permissionLevel?: PermissionLevel;
  pendingSettings?: StintSettings;
  restoredSettings?: StintSettings;
  questions?: boolean;
  agent: string;
  cwd: string;
  additionalDirectories?: string[];
  prompt: string;
  languageInstruction?: string;
  resume?: {
    sessionId: string;
    progress: StintProgress;
    permissions?: Extract<StintEvent, { type: "permission_request" }>[];
  };
  onEvent: (event: StintLogEvent) => void;
  onProcess?: (attempt: StintProcessAttempt) => void;
  // Reports cleanup of the adapter group and traceable descendants; persistence failure must block the ending.
  onCleanup?: (attemptId: string) => void;
  onSession?: (sessionId: string) => void;
  onPhase?: (phase: StintPhase, result: Partial<AgentStintResult>) => void;
  onPermission?: (
    request: RequestPermissionRequest & {
      requestId: string;
      attemptId?: string;
      forwarded: Promise<void>;
    },
  ) => Promise<RequestPermissionResponse>;
  onQuestion?: (
    request: CreateElicitationRequest,
    context: { forwarded: Promise<void> },
  ) => Promise<
    | {
        action: "accept";
        content: NonNullable<Extract<CreateElicitationResponse, { action: "accept" }>["content"]>;
      }
    | { action: "decline" }
    | { action: "cancel" }
  >;
  handoffTimeoutMs?: number;
  afterTurnTimeoutMs?: number;
  afterTurnRequests?: readonly AfterTurnRequest[];
  checkAvailability?: boolean;
  probeModelOptions?: boolean;
  probeModelOptionsTimeoutMs?: number;
  waitForReplies?: boolean;
  awaitDeveloper?: (context: {
    turn: number;
    stopReason: string;
  }) => Promise<{ kind: "reply"; id: string; text: string } | { kind: "finish" }>;
};
export type AgentStintResult = {
  stopReason: string;
  handoff?: AgentHandoff | null;
  handoffError?: string;
  findings?: Omit<ReviewFinding, "id">[] | null;
  reReviewFindings?: {
    findings: Omit<ReviewFinding, "id">[];
    earlier: { id: string; status: "fixed" | "not-fixed"; note: string }[];
  } | null;
  findingsError?: string;
  findingsRawReply?: string;
  findingsFirstRawReply?: string;
  findingsRepairFirstRawReply?: string;
  [field: string]: unknown;
};
export type AgentStint = {
  ready?: Promise<void>;
  done: Promise<AgentStintResult>;
  queueSetting?: (setting: StintSetting, value: string | undefined) => void;
  cancel: () => Promise<void>;
  interruptTurn?: () => Promise<boolean>;
  suspend?: () => Promise<void>;
};
export type AgentLauncher = (options: AgentStintOptions) => AgentStint;
export type AdapterLauncher = (
  cwd: string,
  env?: NodeJS.ProcessEnv,
  nativeExecutable?: string,
) => ChildProcessWithoutNullStreams;

export const continuationInstruction = `Continue the interrupted turn in this session from the current worktree. Read current project files where needed; they remain authoritative. Do not restart the stage skill or repeat completed work.\n\n${stageCloseInstruction}`;

const agentReadyTimeoutMs = 60_000;

export function createAgentLauncher(
  launchAdapter: AdapterLauncher,
  profile: AgentProfile = codexProfile,
  defaultEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): AgentLauncher {
  const processGroups = platform === "linux" || platform === "darwin";
  return ({
    preparedAgent,
    nativeExecutable,
    env = defaultEnv,
    agent,
    cwd,
    additionalDirectories = [],
    prompt,
    languageInstruction,
    resume,
    onEvent: emitEvent,
    onProcess,
    onCleanup,
    onSession,
    onPhase,
    onPermission,
    onQuestion,
    handoffTimeoutMs,
    afterTurnTimeoutMs = handoffTimeoutMs,
    afterTurnRequests = [handoffRequest],
    checkAvailability = false,
    probeModelOptions = false,
    probeModelOptionsTimeoutMs,
    awaitDeveloper,
    waitForReplies = true,
    permissionLevel = "edit-freely",
    pendingSettings = {},
    restoredSettings = {},
    questions = false,
    attemptId: reservedAttemptId,
  }) => {
    let resolveReady: () => void = () => {};
    let rejectReady: (error: unknown) => void = () => {};
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    void ready.catch(() => {});
    const attemptId = reservedAttemptId ?? randomUUID();
    let probingModels = false;
    const onEvent = (event: StintLogEvent) => {
      if (probingModels && event.type === "other" && event.kind === "config_option_update") return;
      if (!resume) return emitEvent(event);
      emitEvent({
        ...event,
        ...("id" in event ? { id: `${attemptId}:${event.id}` } : {}),
        ...("toolCallId" in event ? { toolCallId: `${attemptId}:${event.toolCallId}` } : {}),
      });
    };
    let loading = !!resume;
    const savedPermissions = new Map(
      (resume?.permissions ?? []).map((request) => [request.requestId, request]),
    );
    let restoringManualPermission = savedPermissions.size > 0;
    const livePermissions = new Set<Promise<void>>();
    const humanPermissions = new Set<Promise<void>>();
    let permissionWaitChanged: (waiting: boolean) => void = () => {};
    function retirePermissions() {
      for (const request of savedPermissions.values())
        emitEvent({
          type: "permission_delivery",
          requestId: request.requestId,
          attemptId: request.attemptId ?? "legacy",
          outcome: "retired",
        });
      savedPermissions.clear();
    }
    let child: ChildProcessWithoutNullStreams | undefined;
    let processAttempt: StintProcessAttempt | undefined;
    let connection: import("@agentclientprotocol/sdk").ClientSideConnection | undefined;
    let acpId: string | undefined;
    let cancelled = false;
    let suspended = false;
    let writersMayHaveStarted = false;
    let settled = false;
    let cancelPermission: () => void = () => {};
    let permissionCancelled = new Promise<RequestPermissionResponse>((resolvePermission) => {
      cancelPermission = () => resolvePermission({ outcome: { outcome: "cancelled" } });
    });
    let cancelQuestions: () => void = () => {};
    let questionsAborted = false;
    let questionsCancelled: Promise<{ action: "cancel" }>;
    function resetQuestionsCancellation() {
      questionsAborted = false;
      questionsCancelled = new Promise((resolveQuestion) => {
        cancelQuestions = () => {
          questionsAborted = true;
          resolveQuestion({ action: "cancel" });
        };
      });
    }
    resetQuestionsCancellation();
    let rejectFailure: (error: Error) => void = () => {};
    const failure = new Promise<never>((_resolve, reject) => {
      rejectFailure = reject;
    });
    void failure.catch(() => {});
    let chunk: { type: "message_delta" | "thought_delta"; id: string } | undefined;
    let nextMessage = 0;
    const messageIds = new Map<string, string>();
    const toolKinds = new Map<string, string>();
    const afterTurnCancellation = new AbortController();
    let afterTurnMessages: Map<string, string> | undefined;
    let workTurn: Promise<{ stopReason: string }> | undefined;
    let workActive = false;
    let turnInterrupt: Promise<boolean> | undefined;
    async function awaitWorkTurn() {
      const result = await Promise.race([workTurn as Promise<{ stopReason: string }>, failure]);
      const interruptRequested = !!turnInterrupt;
      const interrupted = turnInterrupt ? await turnInterrupt.catch(() => false) : false;
      workActive = false;
      turnInterrupt = undefined;
      if (interruptRequested)
        permissionCancelled = new Promise<RequestPermissionResponse>((resolvePermission) => {
          cancelPermission = () => resolvePermission({ outcome: { outcome: "cancelled" } });
        });
      return interrupted ? { ...result, stopReason: "end_turn", interrupted: true } : result;
    }
    let waitingForDeveloper = false;
    let planRevisionRequested = false;
    let stopWaiting: (() => void) | undefined;
    const writes = new Set<Promise<void>>();

    let appliedPermissionLevel = permissionLevel;
    let policy = permissionPolicy(
      profile,
      (pendingSettings.permissionLevel ?? permissionLevel) as PermissionLevel,
    );
    const recheckPermissions = new Set<() => void>();
    const queuedSettings: StintSettings = { ...pendingSettings };
    let configOptions: NonNullable<
      import("@agentclientprotocol/sdk").NewSessionResponse["configOptions"]
    > = [];
    let availableModes: string[] = [];

    async function safePath(path: string, directories = [cwd, ...additionalDirectories]) {
      if (!isAbsolute(path)) throw new CoreTextError({ code: "agent.absolutePaths" });
      const target = resolve(path);
      let existing = target;
      while (
        !(await lstat(existing).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return undefined;
        }))
      )
        existing = dirname(existing);
      const realExisting = await realpath(existing);
      for (const directory of directories) {
        const inside = relative(resolve(directory), target);
        const realInside = relative(await realpath(directory), realExisting);
        if (
          [inside, realInside].every(
            (part) => part !== ".." && !part.startsWith("../") && !isAbsolute(part),
          )
        )
          return target;
      }
      throw new CoreTextError({ code: "agent.pathOutside" });
    }

    const done = (async () => {
      if (agent !== profile.id)
        throw new Error(`This launcher supports ${profile.displayName}, not agent ${agent}.`);
      const { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION, RequestError } = await import(
        "@agentclientprotocol/sdk"
      );
      if (cancelled) return { stopReason: "cancelled" };
      if (preparedAgent && preparedAgent.agent !== agent)
        throw new Error("Prepared agent does not match the requested stint.");
      const marker = preparedAgent ? `stintwork-${attemptId}` : null;
      child = preparedAgent
        ? spawn(process.execPath, [`--title=${marker}`, preparedAgent.adapterEntry], {
            cwd,
            stdio: "pipe",
            detached: processGroups,
            env: preparedAgentEnvironment(preparedAgent, env),
          })
        : launchAdapter(cwd, env, nativeExecutable);
      // Writable.toWeb can resolve before the pipe reports a failed write. Only
      // acknowledge permission and question delivery after the write callback.
      const { stdin } = child;
      const output = new WritableStream<Uint8Array>({
        write(bytes) {
          return new Promise<void>((resolve, reject) => {
            stdin.write(bytes, (error) => (error ? reject(error) : resolve()));
          });
        },
      });
      const forwarding = createPermissionForwarding(
        ndJsonStream(output, toAcpReadable(child.stdout)),
      );
      const fail = (error: Error) => {
        if (!settled) {
          cancelQuestions();
          forwarding.close(error);
          rejectFailure(error);
        }
      };
      child.on("error", (error: NodeJS.ErrnoException) =>
        fail(
          error.code === "ENOENT"
            ? new Error(`${profile.displayName} adapter not found. ${profile.installationHint}`)
            : error,
        ),
      );
      child.on("exit", (code, signal) =>
        fail(
          new Error(`${profile.displayName} exited before the stint ended (${code ?? signal}).`),
        ),
      );
      child.stdin.on("error", fail);
      child.stdout.on("error", fail);
      child.stderr.resume();
      const acp = new ClientSideConnection(
        () => ({
          async sessionUpdate({ update }) {
            if (settled || suspended || loading) return;
            try {
              const kind = update.sessionUpdate;
              if (kind === "config_option_update") configOptions = update.configOptions;
              if (
                (kind === "agent_message_chunk" || kind === "agent_thought_chunk") &&
                update.content.type === "text"
              ) {
                const type = kind === "agent_message_chunk" ? "message_delta" : "thought_delta";
                // Some adapters omit ids. Only anonymous, consecutive chunks share that fallback.
                const id =
                  (update.messageId != null
                    ? messageIds.get(update.messageId)
                    : chunk?.type === type
                      ? chunk.id
                      : undefined) ?? String(++nextMessage);
                if (update.messageId != null) messageIds.set(update.messageId, id);
                chunk = update.messageId == null ? { type, id } : undefined;
                if (type === "message_delta" && afterTurnMessages)
                  afterTurnMessages.set(
                    id,
                    (afterTurnMessages.get(id) ?? "") + update.content.text,
                  );
                onEvent({ type, id, text: update.content.text });
              } else {
                chunk = undefined;
                for (const event of normalizeStintUpdate(update, toolKinds)) onEvent(event);
              }
            } catch (error) {
              fail(error instanceof Error ? error : new Error(String(error)));
            }
          },
          async createElicitation(request) {
            if (checkAvailability) return { action: "cancel" };
            if (request.mode !== "form") return { action: "decline" };
            if (settled || suspended || questionsAborted) return { action: "cancel" };
            chunk = undefined;
            const receipt = forwarding.prepare();
            void receipt.forwarded.catch(() => {});
            try {
              const answer = onQuestion
                ? onQuestion(request, { forwarded: receipt.forwarded })
                : questionsCancelled;
              const response = await Promise.race([answer, questionsCancelled]);
              if (response.action === "cancel")
                receipt.failed(new CoreTextError({ code: "agent.permissionCancelled" }));
              else receipt.respond(response);
              return response;
            } catch (error) {
              const failure = error instanceof Error ? error : new Error(String(error));
              receipt.failed(failure);
              fail(failure);
              throw failure;
            }
          },
          async requestPermission(request) {
            if (checkAvailability) return { outcome: { outcome: "cancelled" as const } };
            writersMayHaveStarted = true;
            if (settled || suspended) throw new CoreTextError({ code: "agent.stintEnded" });
            chunk = undefined;
            const requestId = randomUUID();
            const receipt = forwarding.prepare();
            const forwarded = receipt.forwarded.then(
              () => {
                if (!suspended)
                  onEvent({
                    type: "permission_delivery",
                    requestId,
                    attemptId,
                    outcome: "written",
                  });
              },
              (error) => {
                if (!suspended)
                  onEvent({ type: "permission_delivery", requestId, attemptId, outcome: "failed" });
                throw error;
              },
            );
            livePermissions.add(forwarded);
            const received = () => {
              livePermissions.delete(forwarded);
              humanPermissions.delete(forwarded);
              permissionWaitChanged(humanPermissions.size > 0);
            };
            void forwarded.then(received, received);
            void forwarded.catch((error) => {
              if (!suspended && !cancelled && event.decision.outcome !== "cancelled") fail(error);
            });
            let previous: Extract<StintEvent, { type: "permission_request" }> | undefined;
            for (const saved of savedPermissions.values()) {
              let details: unknown;
              try {
                details = JSON.parse(saved.details ?? "null");
              } catch {
                /* Unparseable details cannot establish a match. */
              }
              if (!details || typeof details !== "object" || Array.isArray(details)) continue;
              const sorted = (options: typeof saved.options) =>
                options
                  .map(({ optionId, name, kind }) => ({ optionId, name, kind }))
                  .sort((a, b) => a.optionId.localeCompare(b.optionId));
              if (
                // A continuation can reissue the same operation with a new provider ID.
                isDeepStrictEqual(
                  { ...details, toolCallId: undefined },
                  { ...request.toolCall, toolCallId: undefined },
                ) &&
                isDeepStrictEqual(sorted(saved.options), sorted(request.options))
              ) {
                previous = saved;
                savedPermissions.delete(saved.requestId);
                break;
              }
            }
            const event: Extract<StintEvent, { type: "permission" }> = {
              type: "permission",
              requestId,
              attemptId,
              toolCallId: request.toolCall.toolCallId,
              title: request.toolCall.title ?? null,
              kind: request.toolCall.kind ?? null,
              automatic: false,
              decision: {
                outcome: "failed",
                reason: coreText({ code: "permission.undecided" }).text,
              },
            };
            let response: RequestPermissionResponse;
            try {
              if (
                policy.autoAnswer !== "autonomous" &&
                profile.id === "antigravity" &&
                request.options.some(
                  (option) =>
                    !(
                      (option.optionId === "allow" && option.kind === "allow_once") ||
                      (option.optionId === "deny" && option.kind === "reject_once")
                    ),
                )
              ) {
                response = { outcome: { outcome: "cancelled" } };
                event.decision = { outcome: "cancelled" };
                onEvent(event);
                receipt.respond(response);
                return response;
              }
              const automaticOption = async (
                rechecking = false,
              ): Promise<(typeof request.options)[number] | null | false | undefined> => {
                const currentPolicy = policy;
                if (currentPolicy.autoAnswer === "autonomous")
                  return request.options.find((option) => option.kind === "allow_once");
                const temporaryRoot = tmpdir();
                const resolvedTemporaryRoot = await realpath(temporaryRoot).catch(
                  () => temporaryRoot,
                );
                const temporaryDirectories =
                  currentPolicy.autoAnswer === "edit-freely"
                    ? [...new Set([temporaryRoot, resolvedTemporaryRoot, "/tmp", "/private/tmp"])]
                    : [];
                const targets = permissionPaths(
                  currentPolicy.autoAnswer,
                  request.toolCall,
                  cwd,
                  temporaryDirectories,
                );
                const existingTemporaryDirectories = (
                  await Promise.all(
                    temporaryDirectories.map(async (directory) =>
                      (await realpath(directory).catch(() => null)) ? directory : null,
                    ),
                  )
                ).filter((directory): directory is string => directory !== null);
                const inside =
                  targets &&
                  (await Promise.all(
                    targets.map((path) => {
                      const inside = relative(resolve(cwd), path);
                      return safePath(
                        path,
                        inside !== ".." && !inside.startsWith("../") && !isAbsolute(inside)
                          ? [cwd]
                          : existingTemporaryDirectories,
                      );
                    }),
                  ).then(
                    () => true,
                    () => false,
                  ));
                const allowed =
                  (!restoringManualPermission || rechecking) &&
                  inside &&
                  request.options.find((option) => option.kind === "allow_once");
                return policy === currentPolicy ? allowed : automaticOption(rechecking);
              };
              const allowed = await automaticOption();
              const evaluatedPolicy = policy;
              event.automatic = !!allowed;
              if (previous && !allowed && onPermission) {
                humanPermissions.add(forwarded);
                permissionWaitChanged(true);
              }
              const answer = allowed
                ? Promise.resolve({
                    outcome: { outcome: "selected" as const, optionId: allowed.optionId },
                  })
                : onPermission
                  ? onPermission({ ...request, requestId, attemptId, forwarded })
                  : permissionCancelled;
              void answer.catch(() => {});
              onEvent({
                type: "permission_request",
                requestId,
                attemptId,
                binding: "live",
                ...(previous
                  ? {
                      logicalRequestId: previous.logicalRequestId ?? previous.requestId,
                      raisedAt: previous.raisedAt,
                    }
                  : {}),
                details: JSON.stringify(request.toolCall, null, 2),
                toolCallId: event.toolCallId,
                title: event.title,
                kind: event.kind,
                automatic: event.automatic,
                options: request.options.map(({ optionId, name, kind }) => ({
                  optionId,
                  name,
                  kind,
                })),
              });
              // A different live request proves the recovered turn has moved on. Preserve
              // manual consent for this request, but do not keep dead saved callbacks waiting.
              if (!previous) retirePermissions();
              let resolveAutomatic: (response: RequestPermissionResponse) => void = () => {};
              const automaticAnswer = new Promise<RequestPermissionResponse>((resolve) => {
                resolveAutomatic = resolve;
              });
              let active = true;
              let automaticResponse: RequestPermissionResponse | undefined;
              const recheck = () => {
                void automaticOption(true)
                  .then((option) => {
                    if (active && option && !automaticResponse) {
                      automaticResponse = {
                        outcome: { outcome: "selected", optionId: option.optionId },
                      };
                      resolveAutomatic(automaticResponse);
                    }
                  })
                  .catch(fail);
              };
              if (!allowed) {
                recheckPermissions.add(recheck);
                if (policy !== evaluatedPolicy) recheck();
              }
              const selectedResponse = await Promise.race([
                answer,
                automaticAnswer,
                permissionCancelled,
                failure,
              ]).finally(() => {
                active = false;
                recheckPermissions.delete(recheck);
              });
              if (selectedResponse === automaticResponse) event.automatic = true;
              response = { outcome: { ...selectedResponse.outcome } };
              if (response.outcome.outcome === "selected") {
                const optionId = response.outcome.optionId;
                const selected = request.options.find((option) => option.optionId === optionId);
                if (!selected) throw new CoreTextError({ code: "agent.permissionOption" });
                event.decision = { outcome: "selected", optionId, kind: selected.kind };
                if (
                  permissionPlan(request.toolCall.rawInput) !== undefined &&
                  (selected.kind === "reject_once" || selected.kind === "reject_always")
                )
                  planRevisionRequested = true;
              } else {
                event.decision = { outcome: "cancelled" };
                receipt.failed(new CoreTextError({ code: "agent.permissionCancelled" }));
              }
              if (!suspended) onEvent(event);
              receipt.respond(response);
            } catch (error) {
              const failure = error instanceof Error ? error : new Error(String(error));
              receipt.failed(failure);
              event.decision = { outcome: "failed", reason: failure.message };
              try {
                if (!suspended) onEvent(event);
              } finally {
                fail(failure);
              }
              throw failure;
            }
            return response;
          },
          async readTextFile({ path, line, limit }) {
            if (line != null && (!Number.isInteger(line) || line < 1))
              throw new Error("line must be positive");
            if (limit != null && (!Number.isInteger(limit) || limit < 0))
              throw new Error("limit must be non-negative");
            const content = await readFile(await safePath(path), "utf8");
            if (line == null && limit == null) return { content };
            const start = (line ?? 1) - 1;
            return {
              content: (content.match(/[^\n]*\n|[^\n]+$/g) ?? [])
                .slice(start, limit == null ? undefined : start + limit)
                .join(""),
            };
          },
          async writeTextFile({ path, content }) {
            writersMayHaveStarted = true;
            if (settled || suspended) throw new CoreTextError({ code: "agent.stintEnded" });
            const writing = (async () => {
              const target = await safePath(path);
              await mkdir(dirname(target), { recursive: true });
              await writeFile(target, content, "utf8");
            })();
            writes.add(writing);
            try {
              await writing;
            } finally {
              writes.delete(writing);
            }
            return {};
          },
        }),
        forwarding.stream,
      );
      connection = acp;
      void acp.closed.then(
        () =>
          fail(new Error(`${profile.displayName} ACP transport closed before the stint ended.`)),
        fail,
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      let operationError: unknown;
      function withOriginalError(error: unknown) {
        if (operationError === undefined) return error;
        const message = `${operationError instanceof Error ? operationError.message : String(operationError)}\n${error instanceof Error ? error.message : String(error)}`;
        if (error instanceof Error) {
          error.message = message;
          return error;
        }
        return new Error(message);
      }
      try {
        if (child.pid) {
          const identity = preparedAgent ? processIdentity(child.pid) : undefined;
          const ownerIdentity = preparedAgent ? processIdentity(process.pid) : undefined;
          processAttempt = {
            id: attemptId,
            owner: {
              pid: process.pid,
              startedAt: new Date(performance.timeOrigin).toISOString(),
              ...(ownerIdentity ? { identity: ownerIdentity } : {}),
            },
            pid: child.pid,
            marker,
            ...(identity ? { identity } : {}),
            ...(preparedAgent && processGroups ? { processGroup: true } : {}),
          };
          onProcess?.(processAttempt);
        }
        const initialize = (async () => {
          const initialized = await acp.initialize({
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {
              fs: { readTextFile: true, writeTextFile: true },
              terminal: false,
              elicitation: { form: {} },
            },
            clientInfo: { name: "stintwork", version: "0.0.0" },
          });
          if (cancelled || settled) throw new CoreTextError({ code: "agent.stintCancelled" });
          if (
            additionalDirectories.length &&
            initialized.agentCapabilities?.sessionCapabilities?.additionalDirectories == null
          )
            throw new Error(
              `${profile.displayName} does not support additional writable directories. ${profile.installationHint}`,
            );
          if (resume && !initialized.agentCapabilities?.loadSession)
            throw new Error(`${profile.displayName} does not support loadSession.`);
          const directories = {
            cwd,
            mcpServers: [],
            ...(additionalDirectories.length ? { additionalDirectories } : {}),
          };
          writersMayHaveStarted = true;
          const opened = resume
            ? await acp.loadSession({ ...directories, sessionId: resume.sessionId })
            : await acp.newSession(directories);
          configOptions = opened.configOptions ?? [];
          availableModes = opened.modes?.availableModes.map(({ id }) => id) ?? [];
          if (configOptions.length)
            onEvent({ type: "other", kind: "config_option_update", update: { configOptions } });
          if (cancelled || settled) throw new CoreTextError({ code: "agent.stintCancelled" });
          acpId = resume ? resume.sessionId : (opened as { sessionId: string }).sessionId;
          // Synchronous persistence is part of opening the session, before even mode setup.
          onSession?.(acpId);
          const initialMode = permissionPolicy(profile, appliedPermissionLevel).mode;
          if (initialMode !== null) {
            const mode = initialMode;
            const option =
              configOptions.find((entry) => entry.category === "mode" && entry.type === "select") ??
              configOptions.find((entry) => entry.id === "mode" && entry.type === "select");
            const choices =
              option?.type === "select"
                ? option.options.flatMap((item) => ("options" in item ? item.options : [item]))
                : [];
            if (option && choices.some((item) => item.value === mode)) {
              const response = await acp.setSessionConfigOption({
                sessionId: acpId,
                configId: option.id,
                value: mode,
              });
              configOptions = response.configOptions;
              onEvent({ type: "other", kind: "config_option_update", update: { configOptions } });
            } else if (availableModes.includes(mode)) {
              await acp.setSessionMode({ sessionId: acpId, modeId: mode });
            } else {
              throw new Error(`${profile.displayName} does not offer the required ${mode} mode.`);
            }
          }
          for (const setting of ["model", "reasoning_effort", "speed"] as const) {
            const value = (!resume && pendingSettings[setting]) || restoredSettings[setting];
            const option = settingOption(configOptions, setting);
            const choices =
              option?.type === "select"
                ? option.options.flatMap((item) => ("options" in item ? item.options : [item]))
                : [];
            if (value && option && choices.some((item) => item.value === value)) {
              const response = await acp.setSessionConfigOption({
                sessionId: acpId,
                configId: option.id,
                value,
              });
              configOptions = response.configOptions;
              onEvent({ type: "other", kind: "config_option_update", update: { configOptions } });
              if (!resume && pendingSettings[setting] === value) {
                onEvent({ type: "other", kind: "settings_applied", update: { setting, value } });
                delete queuedSettings[setting];
              }
            } else if (value) {
              onEvent({
                type: "other",
                kind: "settings_unavailable",
                update: {
                  setting,
                  value,
                  currentValue: option?.currentValue ?? "",
                  valueName: choices.find((item) => item.value === value)?.name ?? "",
                  currentName:
                    choices.find((item) => item.value === option?.currentValue)?.name ?? "",
                },
              });
              if (!resume && pendingSettings[setting] === value) delete queuedSettings[setting];
            }
          }
          if (questions && profile.id === "codex") {
            const option = opened.configOptions?.find(
              (item) => item.id === "collaboration_mode" && item.type === "select",
            );
            const choices =
              option?.type === "select"
                ? option.options.flatMap((item) => ("options" in item ? item.options : [item]))
                : [];
            const plan = choices.some((item) => item.value === "plan");
            if (plan)
              await acp.setSessionConfigOption({
                sessionId: acpId,
                configId: "collaboration_mode",
                value: "plan",
              });
            onEvent({
              type: "collaboration",
              mode: plan ? "plan" : "default",
              reason: plan ? "question stage" : "plan collaboration mode not advertised",
            });
          }
          if (cancelled || settled) throw new CoreTextError({ code: "agent.stintCancelled" });
        })();
        const timeout = new Promise<never>((_resolve, reject) => {
          // Recovery's server budget includes warm verification and pauses on live permission waits.
          if (resume) return;
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `The agent took longer than ${agentReadyTimeoutMs / 1000} seconds to start; the machine may be busy. Try again.`,
                ),
              ),
            agentReadyTimeoutMs,
          );
        });
        await Promise.race([initialize, failure, timeout]);
        clearTimeout(timer);
        while (livePermissions.size)
          await Promise.race([Promise.all([...livePermissions]), failure]);
        loading = false;
        if (cancelled) return { stopReason: "cancelled" };
        resolveReady();
        if (checkAvailability) {
          if (probeModelOptions && acpId) {
            probingModels = true;
            let probeTimer: ReturnType<typeof setTimeout> | undefined;
            const timedOut = new Promise<null>((resolve) => {
              if (probeModelOptionsTimeoutMs !== undefined)
                probeTimer = setTimeout(() => resolve(null), probeModelOptionsTimeoutMs);
            });
            const model = settingOption(configOptions, "model");
            const choices =
              model?.type === "select"
                ? model.options.flatMap((entry) => ("options" in entry ? entry.options : [entry]))
                : [];
            for (const choice of choices) {
              if (!model) break;
              if (cancelled || settled) break;
              try {
                const changed = await Promise.race([
                  acp.setSessionConfigOption({
                    sessionId: acpId,
                    configId: model.id,
                    value: choice.value,
                  }),
                  timedOut,
                  failure,
                ]);
                if (!changed) break;
                configOptions = changed.configOptions;
                onEvent({
                  type: "other",
                  kind: "model_options_probe",
                  update: { model: choice.value, configOptions },
                });
              } catch {
                break;
              }
            }
            clearTimeout(probeTimer);
            probingModels = false;
          }
          return { stopReason: "end_turn" };
        }
        const saved = resume?.progress;
        const completed: Partial<AgentStintResult> = saved
          ? {
              ...(saved.handoff !== undefined ? { handoff: saved.handoff } : {}),
              ...(saved.handoffError ? { handoffError: saved.handoffError } : {}),
              ...(saved.findings
                ? {
                    findings: saved.findings.findings,
                    findingsError: saved.findings.error,
                    findingsRawReply: saved.findings.rawReply,
                    findingsFirstRawReply: saved.findings.firstRawReply,
                  }
                : saved.findingsRepairFirstRawReply !== undefined
                  ? {
                      findings: null,
                      findingsError: "stint.findingsRepairFailed",
                      findingsRawReply: saved.findingsRepairFirstRawReply,
                      findingsFirstRawReply: saved.findingsRepairFirstRawReply,
                    }
                  : {}),
            }
          : {};
        let result: AgentStintResult = {
          stopReason: saved?.stopReason ?? "end_turn",
          ...completed,
        };
        if (!saved || saved.phase === "work" || saved.phase === "waiting") {
          if (saved?.phase !== "waiting") {
            onPhase?.("work", resume?.progress.reply ? { reply: resume.progress.reply } : {});
            workActive = true;
            workTurn = acp.prompt({
              sessionId: acpId as string,
              prompt: [
                {
                  type: "text",
                  text: resume
                    ? [continuationInstruction, languageInstruction].filter(Boolean).join("\n\n")
                    : prompt,
                },
              ],
            });
            result = { ...result, ...(await awaitWorkTurn()) };
            if (!suspended) retirePermissions();
            restoringManualPermission = false;
          }
          let turn = 1;
          let resumedWaiting = saved?.phase === "waiting" && !waitForReplies;
          while (
            awaitDeveloper &&
            ((waitForReplies && result.stopReason === "end_turn") ||
              planRevisionRequested ||
              resumedWaiting) &&
            !cancelled &&
            !suspended
          ) {
            planRevisionRequested = false;
            resumedWaiting = false;
            onPhase?.("waiting", result);
            waitingForDeveloper = true;
            const action = await Promise.race([
              awaitDeveloper({ turn, stopReason: result.stopReason }),
              new Promise<{ kind: "finish" }>((resolve) => {
                stopWaiting = () => resolve({ kind: "finish" });
              }),
              failure,
            ]);
            waitingForDeveloper = false;
            stopWaiting = undefined;
            if (cancelled) result = { ...result, stopReason: "cancelled" };
            if (action.kind === "finish") break;
            for (const setting of [
              "permissionLevel",
              "model",
              "reasoning_effort",
              "speed",
            ] as const) {
              const value = queuedSettings[setting];
              if (!value) continue;
              const desired =
                setting === "permissionLevel"
                  ? permissionPolicy(profile, value as PermissionLevel).mode
                  : value;
              const option =
                setting === "permissionLevel"
                  ? (configOptions.find(
                      (entry) => entry.category === "mode" && entry.type === "select",
                    ) ??
                    configOptions.find((entry) => entry.id === "mode" && entry.type === "select"))
                  : settingOption(configOptions, setting);
              const configId = option?.id ?? (setting === "permissionLevel" ? "mode" : setting);
              const choices =
                option?.type === "select"
                  ? option.options.flatMap((item) => ("options" in item ? item.options : [item]))
                  : [];
              let applied = false;
              if (desired && option && choices.some((item) => item.value === desired)) {
                const response = await acp.setSessionConfigOption({
                  sessionId: acpId as string,
                  configId,
                  value: desired,
                });
                configOptions = response.configOptions;
                onEvent({ type: "other", kind: "config_option_update", update: { configOptions } });
                applied = true;
              } else if (
                setting === "permissionLevel" &&
                desired &&
                availableModes.includes(desired)
              ) {
                await acp.setSessionMode({ sessionId: acpId as string, modeId: desired });
                applied = true;
              }
              if (setting === "permissionLevel") appliedPermissionLevel = value as PermissionLevel;
              onEvent(
                applied || setting === "permissionLevel"
                  ? { type: "other", kind: "settings_applied", update: { setting, value } }
                  : {
                      type: "other",
                      kind: "settings_unavailable",
                      update: {
                        setting,
                        value,
                        currentValue: option?.currentValue ?? "",
                        valueName: choices.find((item) => item.value === value)?.name ?? "",
                        currentName:
                          choices.find((item) => item.value === option?.currentValue)?.name ?? "",
                      },
                    },
              );
              if (queuedSettings[setting] === value) delete queuedSettings[setting];
            }
            onPhase?.("work", { reply: action.id });
            chunk = undefined;
            messageIds.clear();
            workActive = true;
            workTurn = acp.prompt({
              sessionId: acpId as string,
              prompt: [
                {
                  type: "text",
                  text: [action.text, stageCloseInstruction, languageInstruction]
                    .filter(Boolean)
                    .join("\n\n"),
                },
              ],
            });
            result = { ...result, interrupted: false, ...(await awaitWorkTurn()) };
            if (!suspended) retirePermissions();
            turn++;
          }
        }
        if (suspended) return { stopReason: "cancelled" };
        if (afterTurnTimeoutMs === undefined) {
          onPhase?.("finalization", result);
          return result;
        }
        resetQuestionsCancellation();
        permissionCancelled = new Promise<RequestPermissionResponse>((resolvePermission) => {
          cancelPermission = () => resolvePermission({ outcome: { outcome: "cancelled" } });
        });
        const afterTurnResults = await collectAfterTurnRequests(
          afterTurnRequests.filter(
            (request) => !(request.resultField in completed) && !(request.errorField in completed),
          ),
          {
            timeoutMs: afterTurnTimeoutMs,
            failure,
            signal: afterTurnCancellation.signal,
            onPermissionWait(listener) {
              // A restored human wait has no answer deadline, including transport delivery.
              if (resume) {
                permissionWaitChanged = listener;
                listener(humanPermissions.size > 0);
              }
              return () => {
                permissionWaitChanged = () => {};
              };
            },
            retryAfterCancel: () => cancelled || result.stopReason === "cancelled",
            onRequest(request, results) {
              if (request.resultField === "handoff" || request.resultField === "findings")
                onPhase?.(request.resultField, { ...result, ...results });
            },
            onRepair(request, rawReply) {
              if (request.resultField === "findings")
                onPhase?.("findings", { ...result, findingsRepairFirstRawReply: rawReply });
            },
            onResult(request, results) {
              if (!suspended) retirePermissions();
              restoringManualPermission = false;
              if (request.resultField === "handoff" || request.resultField === "findings")
                onPhase?.(request.resultField, { ...result, ...results });
            },
            async prompt(text) {
              chunk = undefined;
              messageIds.clear();
              afterTurnMessages = new Map();
              await acp.prompt({
                sessionId: acpId as string,
                prompt: [
                  { type: "text", text: [text, languageInstruction].filter(Boolean).join("\n\n") },
                ],
              });
              return joinAfterTurnMessages([...afterTurnMessages.values()]);
            },
            async cancel() {
              cancelPermission();
              cancelQuestions();
              await Promise.race([
                acp.cancel({ sessionId: acpId as string }).catch(() => {}),
                new Promise<void>((resolveCancel) => setTimeout(resolveCancel, 100)),
              ]);
              resetQuestionsCancellation();
              permissionCancelled = new Promise<RequestPermissionResponse>((resolvePermission) => {
                cancelPermission = () => resolvePermission({ outcome: { outcome: "cancelled" } });
              });
            },
          },
        );
        onPhase?.("finalization", { ...result, ...afterTurnResults });
        return { ...result, ...afterTurnResults };
      } catch (error) {
        operationError = error;
        if (cancelled) return { stopReason: "cancelled" };
        const message = error instanceof Error ? error.message : String(error);
        if (
          (error instanceof RequestError && error.code === RequestError.authRequired().code) ||
          /auth(?:entication)?[ _-]required/i.test(message)
        )
          throw new AgentAuthenticationError(profile);
        if (
          /(?:ENOENT|not found)/i.test(message) &&
          [profile.id, "spawn"].some((name) => message.toLowerCase().includes(name))
        )
          throw new Error(`${profile.displayName} not found. ${profile.installationHint}`);
        const internal = RequestError.internalError();
        if (
          error instanceof RequestError &&
          error.code === internal.code &&
          message.startsWith(internal.message)
        ) {
          const detail = message.slice(internal.message.length);
          throw new CoreTextError(
            detail
              ? { code: "agent.internalErrorDetail", params: { detail } }
              : { code: "agent.internalError" },
          );
        }
        if (error instanceof CoreTextError) throw error;
        throw new Error(message);
      } finally {
        clearTimeout(timer);
        settled = true;
        cancelQuestions();
        forwarding.close(new CoreTextError({ code: "agent.permissionForwardingEnded" }));
        const exited = new Promise<void>((resolveExit) => {
          if (!child?.pid || child.exitCode !== null || child.signalCode !== null) resolveExit();
          else child.once("exit", () => resolveExit());
        });
        try {
          if (processAttempt?.identity && processAttempt.processGroup)
            await stopStintProcesses(
              processAttempt,
              true,
              undefined,
              writersMayHaveStarted ? undefined : exited,
            );
          child.kill("SIGTERM");
          const killTimer = setTimeout(() => child?.kill("SIGKILL"), 300);
          killTimer.unref();
          child.once("exit", () => clearTimeout(killTimer));
        } catch (error) {
          // Ownership failure still blocks checkpointing, but must not keep the CLI alive.
          child.unref();
          // biome-ignore lint/correctness/noUnsafeFinally: Preserve cleanup uncertainty instead of allowing a successful ending or checkpoint.
          throw withOriginalError(error);
        } finally {
          child.stdin.destroy();
          child.stdout.destroy();
          child.stderr.destroy();
        }
        await exited;
        await Promise.allSettled(writes);
        try {
          if (processAttempt?.processGroup && !processAttempt.identity)
            await stopStintProcesses(
              processAttempt,
              true,
              undefined,
              writersMayHaveStarted ? undefined : exited,
            );
          if (processAttempt) {
            if (processAttempt.processGroup) onCleanup?.(processAttempt.id);
            else if (preparedAgent || suspended)
              // biome-ignore lint/correctness/noUnsafeFinally: Missing ownership proof must block cleanup and preserve the earlier failure.
              throw new ProcessOwnershipError(
                `Verified process-tree cleanup is unavailable for this attempt on ${platform}. Only Linux and macOS with recorded process-group ownership are supported. The adapter exited, but its tools may still be writing. Verify and stop the old tools before restarting Stintwork. No checkpoint or completed suspension was recorded.`,
              );
          }
        } catch (error) {
          // biome-ignore lint/correctness/noUnsafeFinally: Cleanup must block checkpointing while retaining the original failure.
          throw withOriginalError(error);
        }
      }
    })();
    void done.then(
      () => rejectReady(new Error(`Stint ended before ${profile.displayName} became ready.`)),
      rejectReady,
    );
    return {
      ready,
      done,
      queueSetting(setting, value) {
        if (setting === "permissionLevel") {
          policy = permissionPolicy(profile, (value ?? appliedPermissionLevel) as PermissionLevel);
          for (const recheck of recheckPermissions) recheck();
        }
        if (value === undefined) delete queuedSettings[setting];
        else queuedSettings[setting] = value;
      },
      interruptTurn() {
        if (turnInterrupt) return turnInterrupt;
        if (
          !awaitDeveloper ||
          !workActive ||
          !workTurn ||
          !connection ||
          !acpId ||
          cancelled ||
          suspended
        )
          return Promise.resolve(false);
        const turn = workTurn;
        const acp = connection;
        const sessionId = acpId;
        turnInterrupt = (async () => {
          try {
            await acp.cancel({ sessionId });
            cancelPermission();
            return (await turn).stopReason === "cancelled";
          } catch (error) {
            turnInterrupt = undefined;
            throw error;
          }
        })();
        return turnInterrupt;
      },
      async suspend() {
        suspended = true;
        cancelled = true;
        afterTurnCancellation.abort(new CoreTextError({ code: "agent.stintCancelled" }));
        cancelPermission();
        cancelQuestions();
        rejectFailure(new CoreTextError({ code: "agent.stintCancelled" }));
        await done;
      },
      async cancel() {
        cancelled = true;
        cancelPermission();
        cancelQuestions();
        const wasWaiting = waitingForDeveloper;
        stopWaiting?.();
        if (!wasWaiting && connection && acpId) {
          await Promise.race([
            connection.cancel({ sessionId: acpId }).catch(() => {}),
            new Promise<void>((resolveCancel) => setTimeout(resolveCancel, 100)),
          ]);
        }
        let acknowledged = false;
        if (workTurn && !waitingForDeveloper)
          await Promise.race([
            workTurn.then(
              () => {
                acknowledged = true;
              },
              () => {},
            ),
            new Promise<void>((resolveCancel) => setTimeout(resolveCancel, 100)),
          ]);
        if (!acknowledged && !wasWaiting)
          rejectFailure(new CoreTextError({ code: "agent.stintCancelled" }));
      },
    };
  };
}

export const startAgentStint: AgentLauncher = createAgentLauncher(
  (cwd, env = process.env, nativeExecutable) => {
    const executable = findExecutable(nativeExecutable ?? (env.CODEX_PATH || "codex"), env);
    if (!executable) throw new Error(`Codex not found. ${codexProfile.installationHint}`);
    return spawn(process.execPath, [adapterEntry("codex-acp")], {
      cwd,
      stdio: "pipe",
      env: preparedAgentEnvironment({ agent: "codex", executable: { path: executable } }, env),
    });
  },
);

export { installedAgentIdentity, readExecutableIdentity } from "./availability.js";

export {
  isSourceConfirmed,
  readSourceConfirmations,
  recordSourceConfirmation,
  type SourceConfirmation,
} from "./source-confirmations.js";
