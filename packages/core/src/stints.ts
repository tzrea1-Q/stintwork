// SPDX-License-Identifier: Apache-2.0

import { isTicketWorktree } from "./ticket-sequence.js";
import { isTicketScope, type TicketScope } from "./start-intent.js";
import type { Brief, BriefHandoff } from "./brief.js";
import { type CoreTextMessage, readCoreTextWire } from "./core-text.js";
import { isReviewFindings, type ReviewFindings } from "./findings.js";
import { isPermissionLevel, type PermissionLevel } from "./permission-levels.js";
import {
  isRichStintEvent,
  type RichStintEvent,
  type StintToolUpdate,
} from "./rich-stint-events.js";
import type { StructuredQuestion } from "./structured-questions.js";
import type { RepoFiles, Warning } from "./work-items.js";

export type StintStatus =
  | "running"
  | "finished"
  | "stopped"
  | "failed"
  | "interrupted"
  | "preparation-failed";
export type StintLaunch = {
  agent: "claude" | "codex";
  source: "installed" | "bundled";
  reason:
    | "compatible"
    | "missing"
    | "below-tested-range"
    | "unparseable"
    | "incompatible"
    | "handshake failed";
  executable: { path: string; version: string; identity: string };
  adapterEntry: string;
  adapterVersion: string;
  cacheKey: string;
  lockDigest: string;
  host: { os: string; arch: string; libc: string; node: string; abi: string };
  permissionLevel: PermissionLevel;
};
export type StintProcessAttempt = {
  id: string;
  owner: { pid: number; startedAt: string; identity?: string };
  pid: number;
  // An observable, unique Node process title; null for launchers without this proof.
  // A PID alone must never authorize signalling a process.
  marker: string | null;
  identity?: string;
  processGroup?: boolean;
};
export type StintPhase = "work" | "waiting" | "handoff" | "findings" | "finalization";
export type StintProgress = {
  phase: StintPhase;
  reply?: string;
  status?: Exclude<StintStatus, "running" | "preparation-failed">;
  error?: string;
  errorMessage?: CoreTextMessage;
  stopReason?: string;
  handoff?: BriefHandoff | null;
  handoffError?: string;
  findings?: ReviewFindings;
  findingsRepairFirstRawReply?: string;
};
export type StintRecovery = {
  version: 1;
  launch?: StintLaunch;
  attempt?: StintProcessAttempt;
  sessionId?: string;
  progress?: StintProgress;
  stopRequestedAt?: string;
  interruptRequestedAt?: string;
  state?: "resuming" | "resumed" | "fallback" | "suspended" | "suspending";
  reason?: string;
};
export type StintRecoveryData =
  | { kind: "launch"; launch: StintLaunch }
  | { kind: "attempt"; attempt: StintProcessAttempt }
  | { kind: "session"; attemptId: string; sessionId: string }
  | { kind: "phase"; attemptId: string; progress: StintProgress }
  | { kind: "cleanup"; attemptId: string }
  | { kind: "stop_requested" }
  | { kind: "interrupt_requested" | "interrupt_failed" }
  | {
      kind: "resume";
      state: "resuming" | "resumed" | "fallback" | "suspended" | "suspending";
      reason?: string;
    };
export type StintRecoveryEntry = {
  type: "recovery";
  version: 1;
  at: string;
} & StintRecoveryData;
export type CheckpointWarning = {
  path: string;
  reasons: ("likely-secret" | "large-file" | "generated-directory")[];
} & ({ excluded: true } | { excluded: false; committed: true; commits: string[] });

export type RiskyPath = Pick<CheckpointWarning, "path" | "reasons"> & { blob: string };

export function isRiskyPaths(value: unknown): value is RiskyPath[] {
  return (
    Array.isArray(value) &&
    value.every(
      (risk) =>
        risk &&
        typeof risk === "object" &&
        typeof risk.blob === "string" &&
        /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(risk.blob) &&
        Object.keys(risk).every((key) => ["path", "reasons", "blob"].includes(key)) &&
        isCheckpointWarnings([{ path: risk.path, reasons: risk.reasons, excluded: true }]),
    )
  );
}

export function isCheckpointWarnings(value: unknown): value is CheckpointWarning[] {
  return (
    Array.isArray(value) &&
    value.every(
      (warning) =>
        warning &&
        typeof warning === "object" &&
        typeof warning.path === "string" &&
        warning.path.length > 0 &&
        !warning.path.startsWith("/") &&
        !warning.path.includes("\0") &&
        !warning.path.split("/").some((part: string) => part === ".." || part === ".") &&
        (warning.excluded === true ||
          (warning.excluded === false &&
            warning.committed === true &&
            Array.isArray(warning.commits) &&
            warning.commits.length > 0 &&
            warning.commits.every(
              (commit: unknown) =>
                typeof commit === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit),
            ))) &&
        Array.isArray(warning.reasons) &&
        warning.reasons.length > 0 &&
        warning.reasons.every(
          (reason: unknown) =>
            typeof reason === "string" &&
            ["likely-secret", "large-file", "generated-directory"].includes(reason),
        ) &&
        Object.keys(warning).every((key) =>
          (warning.excluded
            ? ["path", "reasons", "excluded"]
            : ["path", "reasons", "excluded", "committed", "commits"]
          ).includes(key),
        ),
    )
  );
}
export type StintEvent =
  | {
      type: "question_request";
      requestId: string;
      message: string;
      questions: StructuredQuestion[];
      schema: Record<string, unknown>;
      automatic?: false;
    }
  | {
      type: "question_answer";
      requestId: string;
      answers: Record<string, string | number | boolean | string[]>;
      outcome: "accept" | "decline" | "cancel" | "expired";
    }
  | { type: "collaboration"; mode: "plan" | "default"; reason: string }
  | RichStintEvent
  | {
      type: "developer_message";
      id: string;
      text: string;
      priority?: "plan-revision";
      delivery?: "queued" | "delivered" | "undelivered" | "uncertain" | "withdrawn";
    }
  | {
      type: "reply_delivery";
      id: string;
      delivery: "delivered" | "undelivered" | "uncertain" | "withdrawn";
    }
  | { type: "reply_edit"; id: string; text: string }
  | { type: "conversation_state"; state: "working" | "waiting" | "finishing"; at?: string }
  | {
      type: "message";
      id: string;
      text: string;
      message?: CoreTextMessage;
      at?: string;
      collection?: "handoff" | "findings";
    }
  | { type: "thought"; id: string; text: string }
  | {
      type: "permission";
      requestId?: string;
      attemptId?: string;
      toolCallId: string;
      title: string | null;
      kind: string | null;
      automatic: boolean;
      decision:
        | { outcome: "selected"; optionId: string; kind: string }
        | { outcome: "cancelled" }
        | { outcome: "failed"; reason: string };
    }
  | {
      type: "permission_delivery";
      requestId: string;
      attemptId: string;
      outcome: "written" | "failed" | "retired";
    }
  | { type: "other"; kind: string; update: Record<string, unknown> };
export type StintLogEvent =
  | StintToolUpdate
  | { type: "message_delta" | "thought_delta"; id: string; text: string; at?: string }
  | StintEvent;
const mergeProblems = [
  "unfinished",
  "missingWorkItem",
  "missingTicket",
  "dirty",
  "unresolved",
  "unavailable",
  "confirmation",
] as const;
const resolutionStates = ["running", "failed", "abandoned", "unverified"] as const;
export type TicketConflict = {
  indexDigest?: string;
  resolution?:
    | { state: "waiting" }
    | {
        state: (typeof resolutionStates)[number];
        id: string;
        error?: string;
      };
  target: string;
  tip: string;
  problem: (typeof mergeProblems)[number];
};
export function isTicketConflict(value: unknown): value is TicketConflict {
  const conflict = value as Partial<TicketConflict> | undefined;
  return (
    typeof conflict?.target === "string" &&
    typeof conflict.tip === "string" &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(conflict.tip) &&
    !!conflict.problem &&
    mergeProblems.includes(conflict.problem) &&
    (conflict.indexDigest === undefined ||
      (typeof conflict.indexDigest === "string" && /^[a-f0-9]{64}$/.test(conflict.indexDigest))) &&
    (conflict.resolution === undefined ||
      conflict.resolution?.state === "waiting" ||
      (!!conflict.resolution &&
        resolutionStates.includes(conflict.resolution.state) &&
        typeof conflict.resolution.id === "string" &&
        !!conflict.resolution.id &&
        (conflict.resolution.error === undefined || typeof conflict.resolution.error === "string")))
  );
}

const retentionReasons = [
  "ownership",
  "merge",
  "moved",
  "dirty",
  "untracked",
  "ignored",
  "operation",
  "remove",
  "branch",
] as const;
export type TicketRetention = (typeof retentionReasons)[number];

type TicketMerge =
  | { state: "pending"; before?: string }
  | {
      state: "verified";
      before: string;
      commit: string;
      retained?: TicketRetention;
      retainedAttempts?: {
        stintId: string;
        path: string;
        branch: string;
        reason: TicketRetention;
      }[];
    }
  | {
      state: "blocked";
      before?: string;
      error: string;
      paths: string[];
      conflict?: TicketConflict;
      problem?: TicketConflict["problem"];
    };

export type Stint = {
  id: string;
  workItem: string;
  stage: string;
  kind?: "review" | "fix";
  findingIds?: string[];
  ticket: number | null;
  agent: string;
  conversational?: boolean;
  ticketScope?: TicketScope;
  resolvedBeforeImplement?: number[];
  cause?: {
    stage: string;
    commit: string;
    create?: true;
    ticket?: number;
    resume?: true;
    reviewNote?: string;
    ticketResolution?: { stintId: string; tip: string };
    mergeConflicts?: { mainBranch: string; mainCommit: string; paths: string[] };
    automaticFix?: { reviewStintId: string; reportCommit: string; reportDigest: string };
    reReview?: { fixStintId: string; movedFrom?: string };
    modelFallback?: string;
    model?: string;
  };
  status: StintStatus;
  startedAt: string;
  endedAt: string | null;
  worktree: { path: string; branch: string };
  baseCommit: string;
  // After importing a prior attempt, only changes from this tip belong to the retry.
  memoryBaseCommit?: string;
  retryConflict?: { tip: string; paths: string[] };
  checkpointCommit: string | null;
  ticketMerge?: TicketMerge;
  checkpointWarnings?: CheckpointWarning[];
  dependencySetupStarted?: boolean;
  brief: Brief;
  events: StintEvent[];
  firstAgentTurnAt?: string;
  currentTurnStartedAt?: string;
  waiting?: boolean;
  turnStopped?: boolean;
  finishing?: boolean;
  handoff: BriefHandoff | null;
  handoffAnswer?: { at: string; note: string | null };
  handoffError?: string;
  handoffErrorMessage?: CoreTextMessage;
  findings?: ReviewFindings;
  recovery?: StintRecovery;
  error?: string;
  errorMessage?: CoreTextMessage;
};
export type StintSummary = Pick<
  Stint,
  | "id"
  | "workItem"
  | "stage"
  | "kind"
  | "findingIds"
  | "cause"
  | "ticket"
  | "agent"
  | "status"
  | "startedAt"
  | "endedAt"
  | "error"
  | "errorMessage"
  | "resolvedBeforeImplement"
  | "ticketMerge"
  | "retryConflict"
  | "checkpointCommit"
  | "checkpointWarnings"
  | "dependencySetupStarted"
  | "handoff"
  | "handoffError"
  | "handoffErrorMessage"
  | "handoffAnswer"
  | "findings"
  | "recovery"
> & { lastHandoffStintId?: string; worktree?: Stint["worktree"] };
export type StintLogEntry =
  | StintRecoveryEntry
  | { type: "interrupted"; at: string }
  | {
      type: "started";
      at: string;
      stint: Pick<
        Stint,
        | "id"
        | "workItem"
        | "stage"
        | "kind"
        | "findingIds"
        | "ticket"
        | "agent"
        | "worktree"
        | "baseCommit"
        | "brief"
        | "conversational"
        | "ticketScope"
        | "resolvedBeforeImplement"
        | "cause"
      >;
    }
  | { type: "event"; at: string; event: StintLogEvent }
  | { type: "ticket_retry_merged"; at: string; commit: string }
  | { type: "ticket_retry_conflict"; at: string; tip: string; paths: string[] }
  | { type: "ticket_merge_started"; at: string; before: string; tip: string }
  | { type: "ticket_merge"; at: string; result: Exclude<TicketMerge, { state: "pending" }> }
  | { type: "handoff_answered"; at: string; note: string | null }
  | {
      type: "ended";
      at: string;
      status: Exclude<StintStatus, "running">;
      awaitingMerge?: true;
      stopReason?: string;
      error?: string;
      errorMessage?: CoreTextMessage;
      checkpointCommit?: string;
      checkpointWarnings?: CheckpointWarning[];
      dependencySetupStarted?: boolean;
      handoff?: BriefHandoff | null;
      handoffError?: string;
      handoffErrorMessage?: CoreTextMessage;
      findings?: ReviewFindings;
    };
export type StintLiveMessage = {
  type: "stint";
  stintId: string;
  workItem: string;
  sequence: number;
  entry: StintLogEntry;
};

export function mergeStintEvent(
  events: readonly StintEvent[],
  event: StintLogEvent,
  phase?: StintPhase,
): StintEvent[] {
  if (
    event.type === "developer_message" &&
    events.some((entry) => entry.type === "developer_message" && entry.id === event.id)
  )
    return [...events];
  if (
    event.type === "question_answer" &&
    events.some(
      (previous) =>
        previous.type === "question_answer" &&
        previous.requestId === event.requestId &&
        previous.outcome === event.outcome,
    )
  )
    return [...events];
  if (event.type === "reply_delivery")
    return events.map((entry) =>
      entry.type === "developer_message" && entry.id === event.id
        ? { ...entry, delivery: event.delivery }
        : entry,
    );
  if (event.type === "reply_edit")
    return events.map((entry) =>
      entry.type === "developer_message" && entry.id === event.id && entry.delivery === "queued"
        ? { ...entry, text: event.text }
        : entry,
    );
  if (
    event.type === "question_request" ||
    event.type === "question_answer" ||
    event.type === "collaboration" ||
    event.type === "other" ||
    event.type === "developer_message" ||
    event.type === "conversation_state" ||
    event.type === "permission" ||
    event.type === "permission_request" ||
    event.type === "permission_delivery"
  )
    return [...events, event];
  if (
    event.type === "plan" ||
    event.type === "file_edit" ||
    event.type === "tool_call" ||
    event.type === "tool_call_update"
  ) {
    const normalized: StintEvent =
      event.type === "tool_call_update" ? { ...event, type: "tool_call" } : event;
    const index = events.findIndex((previous) =>
      normalized.type === "plan"
        ? previous.type === "plan" && previous.id === normalized.id
        : normalized.type === "file_edit"
          ? previous.type === "file_edit" &&
            previous.toolCallId === normalized.toolCallId &&
            previous.path === normalized.path
          : previous.type === "tool_call" && previous.toolCallId === normalized.toolCallId,
    );
    return index < 0
      ? [...events, normalized]
      : events.map((previous, position) =>
          position === index ? ({ ...previous, ...normalized } as StintEvent) : previous,
        );
  }
  const delta = event.type === "message_delta" || event.type === "thought_delta";
  const type =
    event.type === "message_delta"
      ? "message"
      : event.type === "thought_delta"
        ? "thought"
        : event.type;
  const message: Extract<StintEvent, { text: string }> = {
    type,
    id: event.id,
    text: event.text,
    ...(event.type === "message" && event.message ? { message: event.message } : {}),
    ...((event.type === "message" || event.type === "message_delta") && event.at
      ? { at: event.at }
      : {}),
  };
  const index = events.findIndex(
    (previous) => previous.type === type && "id" in previous && previous.id === event.id,
  );
  // The first fragment owns the message's origin, including on replay of older logs.
  if (index < 0 && message.type === "message" && !message.message) {
    if (event.type === "message" && event.collection) message.collection = event.collection;
    else if (phase === "handoff" || phase === "findings") message.collection = phase;
  }
  return index < 0
    ? [...events, message]
    : events.map((previous, position) =>
        position === index
          ? {
              ...message,
              ...(previous.type === "message" && previous.collection
                ? { collection: previous.collection }
                : {}),
              ...(previous.type === "message" && previous.at && !("at" in message)
                ? { at: previous.at }
                : {}),
              text: delta && "text" in previous ? previous.text + event.text : event.text,
            }
          : previous,
      );
}

/** Reconstruct only replies that may still need a delivery decision. */
export function reconstructReplies(entries: StintLogEntry[], progress?: StintProgress) {
  let events: StintEvent[] = [];
  for (const entry of entries)
    if (entry.type === "event") events = mergeStintEvent(events, entry.event);
  const messages = events.filter(
    (event): event is Extract<StintEvent, { type: "developer_message" }> =>
      event.type === "developer_message",
  );
  const reverseEntries = [...entries].reverse();
  const lastWaiting = reverseEntries.findIndex(
    (entry) =>
      entry.type === "recovery" && entry.kind === "phase" && entry.progress.phase === "waiting",
  );
  const legacyDelivery =
    lastWaiting < 0
      ? undefined
      : reverseEntries
          .slice(0, lastWaiting)
          .find(
            (entry) =>
              entry.type === "event" &&
              entry.event.type === "reply_delivery" &&
              entry.event.delivery === "delivered",
          );
  const reply =
    progress?.reply ??
    (legacyDelivery?.type === "event" && legacyDelivery.event.type === "reply_delivery"
      ? legacyDelivery.event.id
      : undefined);
  const uncertain = messages.filter(
    (message) =>
      (progress?.phase === "work" || (progress?.phase === "waiting" && !!legacyDelivery)) &&
      reply === message.id &&
      message.delivery !== "uncertain",
  );
  const queued = messages.filter(
    (message) => message.delivery === "queued" && !uncertain.includes(message),
  );
  return {
    queued: [
      ...queued.filter((message) => message.priority === "plan-revision").reverse(),
      ...queued.filter((message) => message.priority !== "plan-revision"),
    ].map(({ id, text }) => ({ id, text })),
    uncertain: uncertain.map(({ id }) => id),
  };
}

/** Keep the primary stint for single-stint consumers without duplicating event logs. */
type ActiveStints = { activeStint: Stint | null; additionalActiveStints?: Stint[] };

export function activeStints(item: ActiveStints): Stint[] {
  return item.activeStint ? [item.activeStint, ...(item.additionalActiveStints ?? [])] : [];
}

export function updateActiveStints(item: ActiveStints, stint: Stint): ActiveStints {
  const running = activeStints(item).filter((entry) => entry.id !== stint.id);
  if (stint.status === "running") running.push(stint);
  running.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));
  return {
    activeStint: running[0] ?? null,
    additionalActiveStints: running.length > 1 ? running.slice(1) : undefined,
  };
}

export function applyStintLogEntry(stint: Stint | null, entry: StintLogEntry): Stint | null {
  if (entry.type === "started") {
    return (
      stint ?? {
        ...entry.stint,
        brief: readCoreTextWire(entry.stint.brief) as Brief,
        status: "running",
        startedAt: entry.at,
        endedAt: null,
        checkpointCommit: null,
        handoff: null,
        events: [],
      }
    );
  }
  if (entry.type === "ticket_retry_conflict")
    return stint?.status === "running" && isTicketWorktree(stint.worktree)
      ? { ...stint, retryConflict: { tip: entry.tip, paths: entry.paths } }
      : stint;
  if (entry.type === "ticket_retry_merged")
    return stint?.status === "running" &&
      isTicketWorktree(stint.worktree) &&
      !stint.memoryBaseCommit
      ? { ...stint, memoryBaseCommit: entry.commit }
      : stint;
  if (entry.type === "ticket_merge_started")
    return stint?.ticketMerge?.state === "pending" && entry.tip === stint.checkpointCommit
      ? { ...stint, ticketMerge: { state: "pending", before: entry.before } }
      : stint;
  if (entry.type === "ticket_merge") {
    const prior = stint?.ticketMerge;
    if (!stint || !prior || prior.state === "verified") return stint;
    const result = entry.result;
    if (
      result.state === "blocked" &&
      result.conflict &&
      (result.conflict.tip !== stint.checkpointCommit ||
        result.conflict.target !== `stintwork/${stint.workItem}`)
    )
      return stint;
    if (prior.state === "blocked") {
      if (!prior.conflict) {
        if (result.before !== (prior.before ?? stint.baseCommit)) return stint;
        if (result.state === "verified") return { ...stint, ticketMerge: result };
        if (result.conflict) return stint;
        return { ...stint, ticketMerge: { ...prior, problem: result.problem } };
      }
      if (prior.before !== result.before) return stint;
      if (result.state === "blocked") {
        if (!result.conflict || result.conflict.indexDigest !== prior.conflict.indexDigest)
          return stint;
        // Replaying an earlier pause cannot restore an automatic attempt or
        // displace the current writer. A retry always has a new stint ID.
        const previous = prior.conflict.resolution;
        const next = result.conflict.resolution;
        if (
          previous &&
          previous.state !== "waiting" &&
          (!next ||
            next.state === "waiting" ||
            (next.id !== previous.id &&
              (previous.state === "running" || next.state !== "running")) ||
            (next.id === previous.id && previous.state !== "running" && next.state === "running"))
        )
          return stint;
        return { ...stint, ticketMerge: { ...prior, conflict: result.conflict } };
      }
    }
    return { ...stint, ticketMerge: result };
  }
  if (entry.type === "handoff_answered")
    return stint && stint.status !== "running" && stint.handoff && !stint.handoffAnswer
      ? { ...stint, handoffAnswer: { at: entry.at, note: entry.note } }
      : stint;
  if (stint?.status !== "running") return stint;
  if (entry.type === "interrupted")
    return {
      ...stint,
      waiting: true,
      turnStopped: true,
      finishing: false,
      recovery: {
        ...stint.recovery,
        version: 1,
        interruptRequestedAt: undefined,
        ...(stint.recovery?.progress
          ? { progress: { ...stint.recovery.progress, phase: "waiting", reply: undefined } }
          : {}),
      },
    };
  if (entry.type === "recovery") {
    const pendingQuestions = new Set<string>();
    for (const event of stint.events) {
      if (event.type === "question_request") pendingQuestions.add(event.requestId);
      if (event.type === "question_answer") pendingQuestions.delete(event.requestId);
    }
    const questionOutcome =
      entry.kind === "stop_requested"
        ? ("cancel" as const)
        : entry.kind === "resume" &&
            ["resuming", "suspending", "suspended", "fallback"].includes(entry.state)
          ? ("expired" as const)
          : null;
    const recovery: StintRecovery = { ...stint.recovery, version: 1 };
    if (entry.kind === "resume") {
      recovery.state = entry.state;
      recovery.reason = entry.reason;
    }
    if (entry.kind === "launch") recovery.launch = entry.launch;
    if (entry.kind === "attempt") recovery.attempt = entry.attempt;
    if (entry.kind === "session") recovery.sessionId = entry.sessionId;
    if (entry.kind === "phase")
      recovery.progress = { ...recovery.progress, ...entry.progress, reply: entry.progress.reply };
    if (entry.kind === "stop_requested") recovery.stopRequestedAt ??= entry.at;
    if (entry.kind === "interrupt_requested") recovery.interruptRequestedAt = entry.at;
    if (entry.kind === "interrupt_failed") recovery.interruptRequestedAt = undefined;
    return {
      ...stint,
      recovery,
      ...(entry.kind === "attempt" &&
      stint.recovery?.attempt &&
      stint.recovery.attempt.id !== entry.attempt.id
        ? {
            events: [
              ...stint.events,
              { type: "other" as const, kind: "attempt_boundary", update: {} },
            ],
          }
        : {}),
      ...(entry.kind === "phase" && entry.progress.phase === "work" && !stint.firstAgentTurnAt
        ? { firstAgentTurnAt: entry.at }
        : {}),
      ...((entry.kind === "resume" &&
        ["resuming", "suspending", "suspended"].includes(entry.state)) ||
      entry.kind === "stop_requested"
        ? {
            events: [
              ...stint.events.map((event) =>
                event.type === "permission_request"
                  ? { ...event, binding: "reconnecting" as const }
                  : event,
              ),
              ...(questionOutcome
                ? [...pendingQuestions].map(
                    (requestId): StintEvent => ({
                      type: "question_answer",
                      requestId,
                      answers: {},
                      outcome: questionOutcome,
                    }),
                  )
                : []),
            ],
          }
        : questionOutcome
          ? {
              events: [
                ...stint.events,
                ...[...pendingQuestions].map(
                  (requestId): StintEvent => ({
                    type: "question_answer",
                    requestId,
                    answers: {},
                    outcome: questionOutcome,
                  }),
                ),
              ],
            }
          : {}),
      ...(entry.kind === "phase"
        ? {
            ...(entry.progress.handoff === undefined ? {} : { handoff: entry.progress.handoff }),
            ...(entry.progress.handoffError === undefined
              ? {}
              : { handoffError: entry.progress.handoffError }),
            ...(entry.progress.findings === undefined ? {} : { findings: entry.progress.findings }),
          }
        : {}),
    };
  }
  if (entry.type === "event")
    return {
      ...stint,
      ...(!stint.firstAgentTurnAt &&
      ((entry.event.type === "conversation_state" && entry.event.state === "working") ||
        entry.event.type === "message_delta" ||
        entry.event.type === "thought_delta" ||
        entry.event.type === "thought" ||
        entry.event.type === "tool_call" ||
        entry.event.type === "tool_call_update" ||
        entry.event.type === "plan" ||
        (entry.event.type === "message" &&
          !entry.event.id.startsWith("agent-preparation-") &&
          !entry.event.id.startsWith("setup-") &&
          !entry.event.message?.code.startsWith("agent.source.") &&
          !entry.event.message?.code.startsWith("agent.reason.") &&
          ![
            "agent.executableDetails",
            "stream.wroteWorkflow",
            "stream.installDependencies",
            "stream.dependenciesReady",
          ].includes(entry.event.message?.code ?? "")))
        ? { firstAgentTurnAt: entry.at }
        : {}),
      ...((entry.event.type === "conversation_state" && entry.event.state === "working") ||
      (entry.event.type === "reply_delivery" && entry.event.delivery === "delivered") ||
      (entry.event.type === "developer_message" && entry.event.delivery === undefined)
        ? {
            turnStopped: false,
            currentTurnStartedAt:
              entry.event.type === "conversation_state" ? (entry.event.at ?? entry.at) : entry.at,
          }
        : {}),
      ...(entry.event.type === "conversation_state"
        ? { waiting: entry.event.state === "waiting", finishing: entry.event.state === "finishing" }
        : (entry.event.type === "reply_delivery" && entry.event.delivery === "delivered") ||
            (entry.event.type === "developer_message" && entry.event.delivery === undefined)
          ? { waiting: false }
          : {}),
      events: mergeStintEvent(
        stint.events,
        entry.event.type === "permission_request"
          ? { ...entry.event, raisedAt: entry.event.raisedAt ?? entry.at }
          : entry.event.type === "conversation_state" ||
              entry.event.type === "message" ||
              entry.event.type === "message_delta" ||
              entry.event.type === "tool_call" ||
              entry.event.type === "tool_call_update"
            ? { ...entry.event, at: entry.event.at ?? entry.at }
            : entry.event,
        stint.recovery?.progress?.phase,
      ),
    };
  return {
    ...stint,
    status: entry.status,
    endedAt: entry.at,
    checkpointCommit: entry.checkpointCommit ?? null,
    ...(entry.awaitingMerge ? { ticketMerge: { state: "pending" as const } } : {}),
    ...(entry.checkpointWarnings ? { checkpointWarnings: entry.checkpointWarnings } : {}),
    ...(entry.dependencySetupStarted === undefined
      ? {}
      : { dependencySetupStarted: entry.dependencySetupStarted }),
    handoff: entry.handoff ?? null,
    ...(entry.findings ? { findings: entry.findings } : {}),
    ...(entry.handoffError ? { handoffError: entry.handoffError } : {}),
    ...(entry.handoffErrorMessage ? { handoffErrorMessage: entry.handoffErrorMessage } : {}),
    ...(entry.error ? { error: entry.error } : {}),
    ...(entry.errorMessage
      ? { errorMessage: entry.errorMessage }
      : entry.status === "preparation-failed" &&
          entry.error === "Start connection closed during preparation."
        ? { errorMessage: { code: "agent.preparationConnectionClosed" as const } }
        : entry.status === "preparation-failed" &&
            entry.error === "Agent source must be selected before launch."
          ? { errorMessage: { code: "agent.preparationSourceRequired" as const } }
          : {}),
  };
}

export function foldStintLog(entries: readonly StintLogEntry[]): Stint | null {
  return entries.reduce<Stint | null>(applyStintLogEntry, null);
}

export function summarizeStint(stint: Stint): StintSummary {
  const { id, workItem, stage, ticket, agent, status, startedAt, endedAt, error } = stint;
  return {
    id,
    workItem,
    stage,
    ...(stint.kind ? { kind: stint.kind } : {}),
    ...(stint.cause ? { cause: stint.cause } : {}),
    ...(stint.findingIds ? { findingIds: stint.findingIds } : {}),
    ticket,
    agent,
    status,
    startedAt,
    endedAt,
    checkpointCommit: stint.checkpointCommit,
    ...(stint.resolvedBeforeImplement
      ? { resolvedBeforeImplement: stint.resolvedBeforeImplement }
      : {}),
    ...(stint.ticketMerge ? { ticketMerge: stint.ticketMerge } : {}),
    ...(stint.retryConflict ? { retryConflict: stint.retryConflict } : {}),
    ...(stint.checkpointWarnings ? { checkpointWarnings: stint.checkpointWarnings } : {}),
    ...(stint.dependencySetupStarted === undefined
      ? {}
      : { dependencySetupStarted: stint.dependencySetupStarted }),
    handoff: stint.handoff,
    ...(stint.findings ? { findings: stint.findings } : {}),
    ...(stint.recovery ? { recovery: stint.recovery } : {}),
    ...(stint.recovery || isTicketWorktree(stint.worktree) ? { worktree: stint.worktree } : {}),
    ...(stint.brief.lastHandoff ? { lastHandoffStintId: stint.brief.lastHandoff.stint } : {}),
    ...(stint.handoffAnswer ? { handoffAnswer: stint.handoffAnswer } : {}),
    ...(stint.handoffError ? { handoffError: stint.handoffError } : {}),
    ...(stint.handoffErrorMessage ? { handoffErrorMessage: stint.handoffErrorMessage } : {}),
    ...(error ? { error } : {}),
    ...(stint.errorMessage ? { errorMessage: stint.errorMessage } : {}),
  };
}

export function isStintEvent(value: unknown): value is StintEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  if (isRichStintEvent(event)) return true;
  if (event.type === "developer_message")
    return (
      typeof event.id === "string" &&
      typeof event.text === "string" &&
      (event.priority === undefined || event.priority === "plan-revision") &&
      (event.delivery === undefined ||
        ["queued", "delivered", "undelivered", "uncertain", "withdrawn"].includes(
          String(event.delivery),
        ))
    );
  if (event.type === "reply_delivery")
    return (
      typeof event.id === "string" &&
      ["delivered", "undelivered", "uncertain", "withdrawn"].includes(String(event.delivery))
    );
  if (event.type === "reply_edit")
    return typeof event.id === "string" && typeof event.text === "string";
  if (event.type === "conversation_state")
    return (
      ["working", "waiting", "finishing"].includes(String(event.state)) &&
      (event.at === undefined || typeof event.at === "string")
    );
  if (event.type === "collaboration")
    return (event.mode === "plan" || event.mode === "default") && typeof event.reason === "string";
  if (event.type === "question_request")
    return (
      typeof event.requestId === "string" &&
      typeof event.message === "string" &&
      !!event.schema &&
      typeof event.schema === "object" &&
      !Array.isArray(event.schema) &&
      (event.automatic === undefined || event.automatic === false) &&
      Array.isArray(event.questions) &&
      event.questions.every(
        (question: Record<string, unknown>) =>
          question &&
          typeof question.id === "string" &&
          typeof question.title === "string" &&
          typeof question.prompt === "string" &&
          typeof question.multiSelect === "boolean" &&
          typeof question.allowOther === "boolean" &&
          typeof question.required === "boolean" &&
          Array.isArray(question.options) &&
          question.options.every(
            (option: Record<string, unknown>) =>
              option &&
              (typeof option.value === "string" || typeof option.value === "boolean") &&
              typeof option.label === "string" &&
              (option.description === undefined || typeof option.description === "string"),
          ),
      )
    );
  if (event.type === "question_answer")
    return (
      typeof event.requestId === "string" &&
      ["accept", "decline", "cancel", "expired"].includes(String(event.outcome)) &&
      !!event.answers &&
      typeof event.answers === "object" &&
      !Array.isArray(event.answers) &&
      Object.values(event.answers as Record<string, unknown>).every(
        (value) =>
          typeof value === "string" ||
          typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value)) ||
          (Array.isArray(value) && value.every((item) => typeof item === "string")),
      )
    );
  if (event.type === "permission_delivery")
    return (
      typeof event.requestId === "string" &&
      typeof event.attemptId === "string" &&
      ["written", "failed", "retired"].includes(String(event.outcome))
    );
  if (event.type === "permission") {
    const decision = event.decision as Record<string, unknown> | undefined;
    return (
      typeof event.toolCallId === "string" &&
      (event.title === null || typeof event.title === "string") &&
      (event.kind === null || typeof event.kind === "string") &&
      typeof event.automatic === "boolean" &&
      (event.requestId === undefined || typeof event.requestId === "string") &&
      (event.attemptId === undefined || typeof event.attemptId === "string") &&
      !!decision &&
      (decision.outcome === "cancelled" ||
        (decision.outcome === "failed" && typeof decision.reason === "string") ||
        (decision.outcome === "selected" &&
          typeof decision.optionId === "string" &&
          typeof decision.kind === "string"))
    );
  }
  return event.type === "other"
    ? typeof event.kind === "string" &&
        !!event.update &&
        typeof event.update === "object" &&
        !Array.isArray(event.update)
    : (event.type === "message" || event.type === "thought") &&
        typeof event.id === "string" &&
        typeof event.text === "string" &&
        (event.type !== "message" ||
          ((event.at === undefined || typeof event.at === "string") &&
            (event.collection === undefined ||
              event.collection === "handoff" ||
              event.collection === "findings")));
}

export function isMergeConflicts(
  value: unknown,
): value is { mainBranch: string; mainCommit: string; paths: string[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.mainBranch === "string" &&
    v.mainBranch.trim().length > 0 &&
    typeof v.mainCommit === "string" &&
    /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(v.mainCommit) &&
    Array.isArray(v.paths) &&
    v.paths.length > 0 &&
    v.paths.every((p) => typeof p === "string" && p.trim().length > 0)
  );
}

export function isStintLogEntry(value: unknown): value is StintLogEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.at !== "string") return false;
  if (entry.type === "interrupted") return !Number.isNaN(Date.parse(entry.at));
  if (entry.type === "recovery") return isStintRecoveryEntry(entry);
  if (entry.type === "handoff_answered")
    return (
      !Number.isNaN(Date.parse(entry.at)) &&
      (entry.note === null || (typeof entry.note === "string" && entry.note.trim().length > 0))
    );
  if (entry.type === "event") {
    if (isStintEvent(entry.event)) return true;
    if (!entry.event || typeof entry.event !== "object") return false;
    const event = entry.event as Record<string, unknown>;
    if (isRichStintEvent(event, true)) return true;
    return (
      (event.type === "message_delta" || event.type === "thought_delta") &&
      typeof event.id === "string" &&
      typeof event.text === "string" &&
      (event.at === undefined || typeof event.at === "string")
    );
  }
  if (
    entry.type === "ticket_merge" ||
    entry.type === "ticket_merge_started" ||
    entry.type === "ticket_retry_merged" ||
    entry.type === "ticket_retry_conflict"
  ) {
    const sha = (value: unknown) =>
      typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
    if (entry.type === "ticket_retry_merged") return sha(entry.commit);
    if (entry.type === "ticket_retry_conflict")
      return (
        sha(entry.tip) &&
        Array.isArray(entry.paths) &&
        entry.paths.length > 0 &&
        entry.paths.every(
          (p) =>
            typeof p === "string" &&
            p.trim().length > 0 &&
            !p.startsWith("/") &&
            !p.split("/").includes(".."),
        )
      );
    if (entry.type === "ticket_merge_started") return sha(entry.before) && sha(entry.tip);
    const result = entry.result as Record<string, unknown> | undefined;
    return (
      (result?.state === "verified" &&
        sha(result.before) &&
        sha(result.commit) &&
        (result.retained === undefined ||
          retentionReasons.includes(result.retained as TicketRetention)) &&
        (result.retainedAttempts === undefined ||
          (Array.isArray(result.retainedAttempts) &&
            result.retainedAttempts.every(
              (entry) =>
                entry &&
                typeof entry.stintId === "string" &&
                typeof entry.path === "string" &&
                typeof entry.branch === "string" &&
                retentionReasons.includes(entry.reason),
            )))) ||
      (result?.state === "blocked" &&
        (result.before === undefined || sha(result.before)) &&
        (result.problem === undefined ||
          mergeProblems.includes(result.problem as TicketConflict["problem"])) &&
        (result.conflict === undefined ||
          (sha(result.before) && isTicketConflict(result.conflict))) &&
        typeof result.error === "string" &&
        Array.isArray(result.paths) &&
        result.paths.every((path) => typeof path === "string"))
    );
  }
  if (entry.type === "ended")
    return (
      (entry.awaitingMerge === undefined ||
        (entry.awaitingMerge === true &&
          entry.status === "finished" &&
          !!entry.checkpointCommit)) &&
      ["finished", "stopped", "failed", "interrupted", "preparation-failed"].includes(
        String(entry.status),
      ) &&
      (entry.checkpointWarnings === undefined || isCheckpointWarnings(entry.checkpointWarnings)) &&
      (entry.dependencySetupStarted === undefined ||
        typeof entry.dependencySetupStarted === "boolean") &&
      (entry.findings === undefined || isReviewFindings(entry.findings)) &&
      ["error", "stopReason", "checkpointCommit", "handoffError"].every(
        (key) => entry[key] === undefined || typeof entry[key] === "string",
      ) &&
      (entry.handoff === undefined || entry.handoff === null || isBriefHandoff(entry.handoff))
    );
  if (entry.type !== "started" || !entry.stint || typeof entry.stint !== "object") return false;
  const stint = entry.stint as Record<string, unknown>;
  const resolution = (stint.cause as Stint["cause"])?.ticketResolution;
  if (
    resolution !== undefined &&
    (!resolution ||
      !stint.ticket ||
      typeof resolution.stintId !== "string" ||
      !resolution.stintId ||
      typeof resolution.tip !== "string" ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(resolution.tip))
  )
    return false;
  const worktree = stint.worktree as Record<string, unknown> | undefined;
  const brief = stint.brief as Record<string, unknown> | undefined;
  return (
    ["id", "workItem", "stage", "agent", "baseCommit"].every(
      (key) => typeof stint[key] === "string",
    ) &&
    (stint.resolvedBeforeImplement === undefined ||
      (Array.isArray(stint.resolvedBeforeImplement) &&
        stint.resolvedBeforeImplement.every(Number.isSafeInteger))) &&
    (stint.ticketScope === undefined || isTicketScope(stint.ticketScope)) &&
    (stint.conversational === undefined || typeof stint.conversational === "boolean") &&
    (stint.kind === undefined || stint.kind === "review" || stint.kind === "fix") &&
    (stint.findingIds === undefined ||
      (Array.isArray(stint.findingIds) &&
        stint.findingIds.every((id) => typeof id === "string" && id.length > 0))) &&
    (stint.cause === undefined ||
      (!!stint.cause &&
        typeof stint.cause === "object" &&
        typeof (stint.cause as Record<string, unknown>).stage === "string" &&
        typeof (stint.cause as Record<string, unknown>).commit === "string" &&
        ((stint.cause as Record<string, unknown>).create === undefined ||
          (stint.cause as Record<string, unknown>).create === true) &&
        ((stint.cause as Record<string, unknown>).resume === undefined ||
          (stint.cause as Record<string, unknown>).resume === true) &&
        ((stint.cause as Record<string, unknown>).ticket === undefined ||
          (Number.isSafeInteger((stint.cause as Record<string, unknown>).ticket) &&
            Number((stint.cause as Record<string, unknown>).ticket) > 0)) &&
        ((stint.cause as Record<string, unknown>).reReview === undefined ||
          (typeof (stint.cause as Record<string, unknown>).reReview === "object" &&
            (stint.cause as Record<string, unknown>).reReview !== null &&
            typeof ((stint.cause as Record<string, unknown>).reReview as Record<string, unknown>)
              .fixStintId === "string" &&
            !!((stint.cause as Record<string, unknown>).reReview as Record<string, unknown>)
              .fixStintId &&
            (((stint.cause as Record<string, unknown>).reReview as Record<string, unknown>)
              .movedFrom === undefined ||
              (typeof ((stint.cause as Record<string, unknown>).reReview as Record<string, unknown>)
                .movedFrom === "string" &&
                /^[a-f\d]{40}([a-f\d]{24})?$/i.test(
                  ((stint.cause as Record<string, unknown>).reReview as Record<string, string>)
                    .movedFrom,
                ))))) &&
        ((stint.cause as Record<string, unknown>).mergeConflicts === undefined ||
          (stint.kind === "fix" &&
            (stint.findingIds === undefined ||
              (Array.isArray(stint.findingIds) && stint.findingIds.length === 0)) &&
            (stint.cause as Record<string, unknown>).automaticFix === undefined &&
            isMergeConflicts((stint.cause as Record<string, unknown>).mergeConflicts))) &&
        ((stint.cause as Record<string, unknown>).automaticFix === undefined ||
          (typeof (stint.cause as Record<string, unknown>).automaticFix === "object" &&
            (stint.cause as Record<string, unknown>).automaticFix !== null &&
            typeof (
              (stint.cause as Record<string, unknown>).automaticFix as Record<string, unknown>
            ).reviewStintId === "string" &&
            typeof (
              (stint.cause as Record<string, unknown>).automaticFix as Record<string, unknown>
            ).reportCommit === "string" &&
            typeof (
              (stint.cause as Record<string, unknown>).automaticFix as Record<string, unknown>
            ).reportDigest === "string")) &&
        ((stint.cause as Record<string, unknown>).automaticFix === undefined ||
          /^[a-f0-9]{64}$/.test(
            String(
              ((stint.cause as Record<string, unknown>).automaticFix as Record<string, unknown>)
                .reportDigest,
            ),
          )) &&
        ["modelFallback", "model", "reviewNote"].every(
          (key) =>
            (stint.cause as Record<string, unknown>)[key] === undefined ||
            typeof (stint.cause as Record<string, unknown>)[key] === "string",
        ))) &&
    (stint.ticket === null ||
      (Number.isSafeInteger(stint.ticket) && (stint.ticket as number) > 0)) &&
    typeof worktree?.path === "string" &&
    typeof worktree.branch === "string" &&
    typeof brief?.prompt === "string" &&
    (brief.permissionLevel === undefined || isPermissionLevel(brief.permissionLevel)) &&
    (brief.language === undefined || brief.language === "en" || brief.language === "zh-CN") &&
    (brief.questions === undefined || typeof brief.questions === "boolean") &&
    (brief.developerNotes === undefined ||
      (Array.isArray(brief.developerNotes) &&
        brief.developerNotes.every(
          (note) =>
            note &&
            typeof note === "object" &&
            ["id", "at", "text"].every((key) => typeof note[key] === "string") &&
            (note.source === undefined || note.source === "review"),
        ))) &&
    (brief.checkpointCommit == null || typeof brief.checkpointCommit === "string") &&
    (brief.skill === null || typeof brief.skill === "string") &&
    (brief.lastHandoff === null || isBriefHandoff(brief.lastHandoff)) &&
    Array.isArray(brief.changedPaths) &&
    brief.changedPaths.every((path) => typeof path === "string") &&
    Array.isArray(brief.pointers) &&
    brief.pointers.every(
      (pointer) =>
        pointer &&
        typeof pointer === "object" &&
        typeof pointer.path === "string" &&
        (typeof pointer.reason === "string" ||
          (pointer.reason &&
            typeof pointer.reason === "object" &&
            "text" in pointer.reason &&
            typeof pointer.reason.text === "string")),
    )
  );
}

export function isBriefHandoff(value: unknown): value is BriefHandoff {
  return (
    !!value &&
    typeof value === "object" &&
    ["stint", "agent", "stoppedAt", "unresolved", "nextStep"].every(
      (key) => typeof (value as Record<string, unknown>)[key] === "string",
    )
  );
}

function isStintRecoveryEntry(entry: Record<string, unknown>): boolean {
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const keys = (value: Record<string, unknown>, allowed: string[]) =>
    Object.keys(value).every((key) => allowed.includes(key));
  const text = (value: unknown): value is string =>
    typeof value === "string" && !!value.trim() && !value.includes("\0");
  const absolute = (value: unknown) => text(value) && /^(?:\/|[a-z]:[\\/])/i.test(value);
  const pid = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
  const date = (value: unknown) => text(value) && !Number.isNaN(Date.parse(value));
  const common = ["type", "version", "at", "kind"];
  if (entry.version !== 1 || !date(entry.at)) return false;
  if (["stop_requested", "interrupt_requested", "interrupt_failed"].includes(String(entry.kind)))
    return keys(entry, common);
  if (entry.kind === "resume")
    return (
      keys(entry, [...common, "state", "reason"]) &&
      ["resuming", "resumed", "fallback", "suspended", "suspending"].includes(
        String(entry.state),
      ) &&
      (entry.reason === undefined || text(entry.reason))
    );
  if (entry.kind === "cleanup")
    return keys(entry, [...common, "attemptId"]) && text(entry.attemptId);
  if (entry.kind === "session")
    return (
      keys(entry, [...common, "attemptId", "sessionId"]) &&
      text(entry.attemptId) &&
      text(entry.sessionId)
    );
  if (entry.kind === "attempt") {
    const attempt = entry.attempt;
    return (
      keys(entry, [...common, "attempt"]) &&
      record(attempt) &&
      keys(attempt, ["id", "owner", "pid", "marker", "identity", "processGroup"]) &&
      text(attempt.id) &&
      pid(attempt.pid) &&
      (attempt.identity === undefined || text(attempt.identity)) &&
      (attempt.processGroup === undefined || typeof attempt.processGroup === "boolean") &&
      (attempt.marker === null || attempt.marker === `stintwork-${attempt.id}`) &&
      record(attempt.owner) &&
      keys(attempt.owner, ["pid", "startedAt", "identity"]) &&
      pid(attempt.owner.pid) &&
      (attempt.owner.identity === undefined || text(attempt.owner.identity)) &&
      date(attempt.owner.startedAt)
    );
  }
  if (entry.kind === "phase") {
    const progress = entry.progress;
    return (
      keys(entry, [...common, "attemptId", "progress"]) &&
      text(entry.attemptId) &&
      record(progress) &&
      keys(progress, [
        "phase",
        "reply",
        "status",
        "error",
        "errorMessage",
        "stopReason",
        "handoff",
        "handoffError",
        "findings",
        "findingsRepairFirstRawReply",
      ]) &&
      ["work", "waiting", "handoff", "findings", "finalization"].includes(String(progress.phase)) &&
      (progress.reply === undefined || text(progress.reply)) &&
      (progress.status === undefined ||
        (progress.phase === "finalization" &&
          ["finished", "stopped", "failed", "interrupted"].includes(String(progress.status)))) &&
      (progress.error === undefined || text(progress.error)) &&
      (progress.errorMessage === undefined ||
        (record(progress.errorMessage) && text(progress.errorMessage.code))) &&
      (progress.stopReason === undefined || text(progress.stopReason)) &&
      (progress.handoff === undefined ||
        progress.handoff === null ||
        isBriefHandoff(progress.handoff)) &&
      (progress.handoffError === undefined || text(progress.handoffError)) &&
      (progress.findings === undefined || isReviewFindings(progress.findings)) &&
      (progress.findingsRepairFirstRawReply === undefined ||
        typeof progress.findingsRepairFirstRawReply === "string")
    );
  }
  if (entry.kind !== "launch" || !keys(entry, [...common, "launch"]) || !record(entry.launch))
    return false;
  const launch = entry.launch;
  return (
    keys(launch, [
      "agent",
      "source",
      "reason",
      "executable",
      "adapterEntry",
      "adapterVersion",
      "cacheKey",
      "lockDigest",
      "host",
      "permissionLevel",
    ]) &&
    ["claude", "codex"].includes(String(launch.agent)) &&
    ["installed", "bundled"].includes(String(launch.source)) &&
    [
      "compatible",
      "missing",
      "below-tested-range",
      "unparseable",
      "incompatible",
      "handshake failed",
    ].includes(String(launch.reason)) &&
    record(launch.executable) &&
    keys(launch.executable, ["path", "version", "identity"]) &&
    absolute(launch.executable.path) &&
    text(launch.executable.version) &&
    text(launch.executable.identity) &&
    absolute(launch.adapterEntry) &&
    text(launch.adapterVersion) &&
    [launch.cacheKey, launch.lockDigest].every(
      (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value),
    ) &&
    record(launch.host) &&
    keys(launch.host, ["os", "arch", "libc", "node", "abi"]) &&
    ["os", "arch", "libc", "node", "abi"].every((key) =>
      text((launch.host as Record<string, unknown>)[key]),
    ) &&
    isPermissionLevel(launch.permissionLevel)
  );
}

export function indexStints(files: RepoFiles): { stints: Stint[]; warnings: Warning[] } {
  const stints: Stint[] = [];
  const warnings: Warning[] = [];
  const prefix = ".stintwork/local/stints/";
  try {
    for (const path of files.list(prefix).filter((path) => path.endsWith(".jsonl"))) {
      try {
        const cached = files.readStintLog?.(path);
        if (cached) {
          warnings.push(...cached.warnings);
          if (cached.stint) stints.push(cached.stint);
          else warnings.push({ path, message: "Stint log has no usable start; skipped" });
          continue;
        }
        const entries: StintLogEntry[] = [];
        for (const line of (files.read(path) ?? "").split("\n").filter(Boolean)) {
          try {
            const entry: unknown = JSON.parse(line);
            if (!isStintLogEntry(entry)) throw new Error("Invalid stint log entry");
            entries.push(entry);
          } catch {
            warnings.push({ path, message: "Invalid stint log entry; skipped" });
          }
        }
        const stint = foldStintLog(entries);
        if (stint) stints.push(stint);
        else warnings.push({ path, message: "Stint log has no usable start; skipped" });
      } catch (error) {
        warnings.push({ path, message: `Cannot read stint log: ${String(error)}` });
      }
    }
  } catch (error) {
    warnings.push({ path: prefix, message: `Cannot list stint logs: ${String(error)}` });
  }
  stints.sort(
    (first, second) =>
      second.startedAt.localeCompare(first.startedAt) || second.id.localeCompare(first.id),
  );
  return { stints, warnings };
}
