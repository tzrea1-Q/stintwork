// SPDX-License-Identifier: Apache-2.0

import {
  type CoreText,
  configuredChecks,
  evidenceStale,
  failedChecksForApproval,
  gateStints,
  latestReviewStint,
  type ReviewDecision,
  remainingReview,
  reviewStanding,
  sequenceStatus,
  stageAgent,
  unifiedLineDiff,
} from "@stintwork/core";
import type { WorkItemDiff } from "@stintwork/git";
import {
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  FileText,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { StageBriefPreview, TicketBriefPreview } from "../../BriefPreview";
import { eventError, readResponseJson, renderCoreText, useErrorText } from "../../i18n/language";
import { stageName } from "../../i18n/workflow-names";
import { reviewFindings } from "../../ReviewFindings";
import { ReviewDiff } from "../../ReviewOverlay";
import { sourceLabel } from "../../source-label";
import { AgentIcon } from "../../ui/AgentIcon";
import { Button, InlineButton } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { cn } from "../../ui/cn";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../../ui/Dialog";
import { Markdown } from "../../ui/Markdown";
import { ComposerBanner } from "../ComposerBanner";
import { nextStartPreventsManualStart } from "../next-start";
import { reviewRounds } from "../timeline/ReviewRounds";
import type { DrawerState } from "../useDrawerState";
import { ApproveFailedChecks } from "./ApproveFailedChecks";
import { FindingChoices } from "./FindingChoices";
import { MessageExcerpt } from "./MessageExcerpt";
import { ReviewOutcome } from "./ReviewOutcome";
import { ReviewRound } from "./ReviewRound";
import { StageOutput } from "./StageOutput";
import { sequenceMessage } from "./sequence-message";
import { TicketScopeChoice, useTicketScope } from "./TicketScopeChoice";

type Proposal = {
  path: string;
  kind: "added" | "modified" | "deleted";
  hash: string;
  before: string | null;
  after: string | null;
  stintId?: string;
  diff?: string;
};
type Group = {
  path: string;
  hash: string;
  before: string | null;
  after: string | null;
  proposals: Proposal[];
  kind?: Proposal["kind"];
  rejectionChangesContent?: boolean;
};
type UnresolvedItem = { stintId: string; unresolved: string };
type RefusalCondition = {
  id: string;
  ready: boolean;
  label: string | CoreText;
  labelMessage?: unknown;
  action: string | CoreText;
  actionMessage?: unknown;
};

function conditionText(value: string | CoreText, message: unknown, t: DrawerState["t"]) {
  return typeof value === "string"
    ? renderCoreText(message, value, t)
    : renderCoreText(value, value.text, t);
}

function ProposalFile({
  proposal,
  labels,
  children,
  title,
  secondary,
}: {
  proposal: Proposal;
  labels: DrawerState["t"]["conversation"]["closeStage"];
  children?: ReactNode;
  title?: string;
  secondary?: string;
}) {
  const [view, setView] = useState<"diff" | "preview">("diff");
  const [open, setOpen] = useState(false);
  const parts = unifiedLineDiff(proposal.before, proposal.after ?? "");
  const hunks = parts.map((part) => {
    const match = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/.exec(part.header);
    let old = Number(match?.[1] ?? 0);
    let next = Number(match?.[3] ?? 0);
    return {
      header: part.header,
      oldStart: old,
      oldCount: Number(match?.[2] ?? 0),
      newStart: next,
      newCount: Number(match?.[4] ?? 0),
      lines: part.lines.map((line) => ({
        kind: line.kind,
        text: line.text,
        noNewline: line.noNewline,
        oldLine: line.kind === "added" ? null : old++,
        newLine: line.kind === "removed" ? null : next++,
      })),
    };
  });
  const lines = hunks.flatMap((hunk) => hunk.lines);
  const diff: WorkItemDiff = {
    branch: "",
    mainBranch: "",
    mainCommit: "",
    mergeBase: "",
    headCommit: "",
    files: [
      {
        path: proposal.path,
        status: proposal.kind === "deleted" ? "removed" : proposal.kind,
        additions: lines.filter((line) => line.kind === "added").length,
        deletions: lines.filter((line) => line.kind === "removed").length,
        binary: false,
        hunks,
      },
    ],
  };
  return (
    <div className="min-w-0">
      <button
        type="button"
        className="flex min-h-7 w-full min-w-0 items-center gap-2 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span
          className="min-w-0 flex-1 truncate text-left font-mono"
          dir={title ? undefined : "rtl"}
          data-truncate
          title={title ?? proposal.path}
        >
          {title ?? proposal.path}
        </span>
        <span className="shrink-0 text-muted-foreground">{labels[proposal.kind]}</span>
        <span className="text-success-foreground">+{diff.files[0].additions}</span>
        <span className="text-destructive">−{diff.files[0].deletions}</span>
        {secondary && (
          <span
            className="max-w-[40%] min-w-0 truncate text-muted-foreground"
            title={secondary}
            data-truncate
          >
            {secondary}
          </span>
        )}
        <ChevronDown className={`size-3 shrink-0 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="min-w-0 space-y-2 py-2">
          {proposal.path.toLowerCase().endsWith(".md") && (
            <div className="inline-flex rounded-lg bg-input/40 p-0.5">
              <Button
                size="xs"
                variant="ghost"
                className="aria-pressed:bg-input/70 aria-pressed:text-foreground"
                aria-pressed={view === "diff"}
                onClick={() => setView("diff")}
              >
                {labels.diff}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="aria-pressed:bg-input/70 aria-pressed:text-foreground"
                aria-pressed={view === "preview"}
                onClick={() => setView("preview")}
              >
                {labels.preview}
              </Button>
            </div>
          )}
          {view === "preview" ? (
            <Markdown>{proposal.after ?? proposal.before ?? ""}</Markdown>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <ReviewDiff diff={diff} bare />
            </div>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
type Step = {
  id: "handoff" | "checkpoint" | "memory" | "approval";
  status: "pending" | "done" | "failed";
  error?: string;
};
type Progress = {
  steps: Step[];
  decisions: Record<string, "accept" | "reject">;
  unresolvedConfirmed: boolean;
  errorPath?: string;
};
type Preview = {
  canClose?: boolean;
  next?: {
    stage: string;
    agent: string | null;
    willStart: boolean;
    ticket?: number;
    reason?: string;
  } | null;
  proposals: Proposal[];
  blockers: string[];
  unresolved: string | null;
  unresolvedItems?: UnresolvedItem[];
  groups?: Group[];
  requirements?: { id: string; ready: boolean; label: CoreText; action: CoreText }[];
  progress?: Progress;
  cleanupReason?: string;
  recoveryCleanupReason?: string;
};

export function CloseStageCard({
  state,
  onJump,
  onSelect,
  visible = true,
  openRequest = false,
  pager,
}: {
  state: DrawerState;
  visible?: boolean;
  openRequest?: boolean;
  pager?: ReactNode;
  onJump: (kind: "permission" | "question" | "reply" | "working") => void;
  onSelect?: () => void;
}) {
  const { workflow, t } = state;
  const [refreshedItem, setRefreshedItem] = useState<typeof state.item>();
  const [reviewChanged, setReviewChanged] = useState(false);
  useEffect(() => {
    if (state.item) setRefreshedItem(undefined);
  }, [state.item]);
  const item = refreshedItem ?? state.item;
  const ticketResults =
    !item.github && item.stints?.some((stint) => stint.stage === item.stage && !!stint.ticketMerge);
  const attributeStints =
    ticketResults ||
    (item.stints?.filter(
      (stint) => stint.stage === item.stage && stint.status !== "preparation-failed",
    ).length ?? 0) > 1;
  const labels = t.conversation.closeStage;
  const id = useId();
  const stageIndex = workflow.stages.findIndex((stage) => stage.id === item.stage);
  const next = stageIndex < 0 ? undefined : workflow.stages[stageIndex + 1];
  const url = `/api/work-items/${encodeURIComponent(item.slug)}/close-stage`;
  const [expanded, setExpanded] = useState(
    openRequest || !!item.hasCloseStageProgress || !!item.activeStint?.finishing,
  );
  useEffect(() => {
    if (openRequest || item.hasCloseStageProgress || item.activeStint?.finishing) setExpanded(true);
  }, [openRequest, item.hasCloseStageProgress, item.activeStint?.finishing]);
  useEffect(() => {
    const open = (event: Event) => {
      if (
        (event as CustomEvent<string>).detail ===
        `gate-ready:${JSON.stringify([item.slug, item.stage])}`
      )
        setExpanded(true);
    };
    window.addEventListener("stintwork:request", open);
    return () => window.removeEventListener("stintwork:request", open);
  }, [item.slug, item.stage]);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [recoveryDetails, setRecoveryDetails] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const nextName = next ? stageName(workflow, next, t) : "";
  const nextChoice = preview?.next ?? item.nextStageStart;
  const choice = useTicketScope(nextChoice?.ticket !== undefined ? (item.tickets ?? []) : []);
  const { scope, order, numbers, ticket } = choice;
  const unreadable = nextChoice?.reason === "tracker-unavailable" && !item.github;
  const paused =
    !item.github &&
    nextChoice?.reason &&
    ["unknown-blocker", "cycle", "blocked", "tracker-unavailable"].includes(nextChoice.reason)
      ? sequenceStatus(unreadable ? null : item.tickets, [])
      : undefined;
  const nextAgent = nextChoice?.willStart && nextChoice.agent ? nextChoice.agent : null;
  const defaultTitle = nextAgent
    ? nextChoice?.ticket === undefined
      ? t.conversation.nextStart.approve(nextName, agentName(nextAgent, state.agents))
      : scope === "all"
        ? t.conversation.nextStart.approveAll(
            order.length,
            agentName(nextAgent, state.agents),
            !!item.github,
          )
        : scope === "round"
          ? t.conversation.nextStart.approveRound(numbers, agentName(nextAgent, state.agents))
          : t.conversation.nextStart.approveTicket(ticket, agentName(nextAgent, state.agents))
    : labels.title(nextName);
  const [decisions, setDecisions] = useState<Record<string, "accept" | "reject">>({});
  const [confirmed, setConfirmed] = useState(false);
  const [exceptionFor, setExceptionFor] = useState<string>();
  const [acceptingFinding, setAcceptingFinding] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [findingReason, setFindingReason] = useState("");
  const [excludedFindings, setExcludedFindings] = useState<string[]>([]);
  const [fixNote, setFixNote] = useState("");
  const [selectedFollowUps, setSelectedFollowUps] = useState<string[]>([]);
  const [showFixNote, setShowFixNote] = useState(false);
  const fixNoteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (showFixNote) fixNoteRef.current?.focus();
  }, [showFixNote]);
  const [findingDecisions, setFindingDecisions] = useState<ReviewDecision[]>(
    item.reviewDecisions ?? [],
  );
  useEffect(() => setFindingDecisions(item.reviewDecisions ?? []), [item.reviewDecisions]);
  const confirmedItemsRef = useRef<string>();
  const [changed, setChanged] = useState<string[]>([]);
  const [conflictPath, setConflictPath] = useState("");
  const [error, setError] = useErrorText({
    memoryConflict: labels.memoryConflict(conflictPath),
    loadFailed: labels.loadFailed,
    recoveryFailed: labels.recoveryFailed,
    checksFailed: t.review.checks.updateError,
    decisionFailed: t.review.diff.updateError,
    changed: labels.changed,
    eligibilityChanged: t.conversation.sequence.changed,
    noCheckpoint: labels.noCheckpoint,
    failedClose: labels.failedClose,
    memoryFailed: labels.memoryFailed,
  });
  const [refusal, setRefusal] = useState<{
    reason?: string;
    conditions?: RefusalCondition[];
  }>();
  const proposalsRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [reviewingCurrent, setReviewingCurrent] = useState(false);
  const [reviewCurrentError, setReviewCurrentError] = useState("");
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const [complete, setComplete] = useState(false);
  const loadVersion = useRef(0);
  const lastRefreshKey = useRef<string>();
  const active = item.activeStint;
  const refreshKey = JSON.stringify({
    stage: item.stage,
    tickets: item.tickets?.map(({ number, status, resolved, blockedBy }) => [
      number,
      status,
      resolved,
      blockedBy,
    ]),
    hasSpec: item.spec !== null,
    warnings: item.outputWarnings,
    github: item.github,
    reviewError: item.reviewEvidenceError,
    risks: item.riskyPaths,
    stageRecord: item.stage ? item.stages?.[item.stage] : undefined,
    gateWriteActive: item.gateWriteActive,
    progress: item.hasCloseStageProgress,
    recoveryBlocked: item.recoveryCleanupBlocked,
    active: active && [
      active.id,
      active.status,
      active.waiting,
      active.finishing,
      active.checkpointCommit,
    ],
    stints: item.stints?.map((stint) => [
      stint.id,
      stint.stage,
      stint.status,
      stint.checkpointCommit,
      stint.ticketMerge?.state,
      stint.handoff?.unresolved,
      stint.handoffAnswer,
      stint.findings?.commit,
      stint.findings?.findings?.map(({ id }) => id),
    ]),
    memoryProposals: item.memoryProposals?.map((proposal) => [
      proposal.path,
      proposal.checkpointCommit,
    ]),
    checks: item.checks,
    checkCommands: item.checkCommands,
    checkExecution: item.checkExecution,
    reviewDecisions: item.reviewDecisions,
    evidenceChangedPaths: item.evidenceChangedPaths,
    headCommit: item.headCommit,
    requests: active?.events
      ?.filter(
        (event) =>
          event.type.includes("permission") ||
          event.type.includes("question") ||
          event.type === "developer_message" ||
          event.type === "reply_delivery",
      )
      .map((event) =>
        event.type === "developer_message" ? [event.type, event.id, event.delivery] : event,
      ),
  });
  const load = useCallback(
    async (signal?: AbortSignal, applied?: () => void) => {
      const version = ++loadVersion.current;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let data: Preview;
      try {
        data = await Promise.race([
          (async () => {
            const response = await fetch(url, { signal });
            if (!response.ok) throw new Error(labels.loadFailed);
            const body = (await response.json()) as Preview;
            if (!Array.isArray(body.proposals) || !Array.isArray(body.blockers))
              throw new Error(labels.loadFailed);
            return body;
          })(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(labels.loadFailed)), 30000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      if (signal?.aborted || version !== loadVersion.current) return data;
      const signature = JSON.stringify(data.unresolvedItems ?? data.unresolved);
      const unresolvedChanged =
        confirmedItemsRef.current !== undefined && confirmedItemsRef.current !== signature;
      if (unresolvedChanged) setConfirmed(false);
      confirmedItemsRef.current = signature;
      applied?.();
      setPreview((previous) => ({ ...data, progress: data.progress ?? previous?.progress }));
      if (data.progress) {
        setExpanded(true);
        setDecisions((previous) => ({ ...data.progress?.decisions, ...previous }));
        if (!unresolvedChanged)
          setConfirmed(
            (previous) =>
              previous ||
              (!(attributeStints || (data.unresolvedItems?.length ?? 0) > 1) &&
                !!data.progress?.unresolvedConfirmed),
          );
      }
      return data;
    },
    [url, labels.loadFailed, attributeStints],
  );
  useEffect(() => {
    if (!visible || busy || complete || lastRefreshKey.current === refreshKey) return;
    const controller = new AbortController();
    void load(controller.signal, () => {
      lastRefreshKey.current = refreshKey;
      setError("");
      setRefusal(undefined);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError({ key: "loadFailed" });
      }
    });
    return () => controller.abort();
  }, [visible, busy, complete, refreshKey, load, setError]);
  useEffect(() => {
    if (!closing) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (closingRef.current) void load(controller.signal).catch(() => {});
    }, 1000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [closing, load]);
  async function retryRecovery() {
    if (busy || !item.activeStint) return;
    loadVersion.current++;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(item.activeStint.id)}/recovery/retry`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      if (!response.ok) {
        setError({ key: "recoveryFailed" });
      }
      await load();
    } catch {
      setError({ key: "recoveryFailed" });
    } finally {
      setBusy(false);
    }
  }
  async function runChecks() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/work-items/${encodeURIComponent(item.slug)}/checks`, {
        method: "POST",
      });
      if (!response.ok) throw new Error();
      await load();
    } catch {
      setError({ key: "checksFailed" });
    } finally {
      setBusy(false);
    }
  }
  async function saveMemory(group: Group) {
    const grouped = group.proposals.length > 1;
    const proposal = group.proposals[0];
    const target = grouped
      ? { path: group.path, hash: group.hash }
      : { id: `memory-proposal:${JSON.stringify([proposal.stintId, group.path])}` };
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/memory-proposals/${grouped ? "group-decision" : "decision"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...target,
            status: decisions[group.path] === "reject" ? "rejected" : "accepted",
          }),
        },
      );
      await load();
      if (!response.ok) {
        const result = await readResponseJson(response);
        if (result.code === "memory-file-conflict") {
          setConflictPath(group.path);
          setError({ key: "memoryConflict" });
        } else {
          setError({ key: result.code === "proposals-changed" ? "changed" : "memoryFailed" });
        }
      }
    } catch {
      setError({ key: "memoryFailed" });
    } finally {
      setBusy(false);
    }
  }
  async function decideFinding(action: "decision" | "send-back", body: object) {
    if (busy || item.activeStint) return false;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/findings/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const result = await readResponseJson(response);
      if (!response.ok) throw new Error(result.reason || t.review.diff.updateError);
      const updates: ReviewDecision[] = result.decisions ?? [result.decision];
      setFindingDecisions((previous) => [
        ...previous.filter(
          (entry) =>
            !updates.some((updated) => updated.kind === entry.kind && updated.id === entry.id),
        ),
        ...updates,
      ]);
      await load();
      return true;
    } catch {
      setError({ key: "decisionFailed" });
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function close(current = preview, confirmation = confirmed, failedChecksReason?: string) {
    if (!current || busy) return;
    setReviewChanged(false);
    loadVersion.current++;
    closingRef.current = true;
    setClosing(true);
    setBusy(true);
    setError("");
    setRefusal(undefined);
    setPreview(
      (previous) =>
        previous && {
          ...previous,
          progress: previous.progress ?? {
            decisions,
            unresolvedConfirmed: confirmation,
            steps: (["handoff", "checkpoint", "memory", "approval"] as const).map((id) => ({
              id,
              status: "pending" as const,
            })),
          },
        },
    );
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decisions,
          ...(nextChoice?.ticket === undefined ? {} : { scope: choice.request }),
          previewHashes: Object.fromEntries(
            (current.groups ?? current.proposals).map(({ path, hash }) => [path, hash]),
          ),
          unresolvedConfirmed: confirmation,
          ...(isReview && (findings.length || risks.length)
            ? {
                acceptRemaining: {
                  findings: findings.map(({ id }) => id),
                  riskyPaths: risks.map(({ path, blob }) => ({ id: path, blob })),
                },
              }
            : {}),
          ...(failedChecksReason ? { failedChecksReason } : {}),
          ...(confirmation &&
          current.unresolvedItems?.length &&
          (attributeStints || current.unresolvedItems.length > 1)
            ? { confirmedUnresolvedItems: current.unresolvedItems }
            : {}),
          ...(confirmation && current.unresolved
            ? { confirmedUnresolved: current.unresolved }
            : {}),
        }),
      });
      loadVersion.current++;
      const result = await response.json();
      if (response.ok) {
        if (result.stage === item.stage) {
          setError(labels.nothingApproved);
          return;
        }
        setComplete(true);
        return;
      }
      if (result.code === "review-changed" && result.preview) {
        const snapshotResponse = await fetch("/api/project", { cache: "no-store" });
        if (!snapshotResponse.ok) throw new Error("refresh failed");
        const snapshot = await snapshotResponse.json();
        const updated = snapshot.workItems?.find(
          (entry: { slug: string }) => entry.slug === item.slug,
        );
        if (!updated) throw new Error("work item missing");
        setRefreshedItem(updated);
        setFindingDecisions(updated.reviewDecisions ?? []);
        setPreview(result.preview);
        setExpanded(true);
        setDetailsOpen(true);
        setReviewChanged(true);
        return;
      }
      if (result.code === "stints-changed" && result.preview) {
        setPreview(result.preview);
        setDecisions({});
        setConfirmed(false);
        confirmedItemsRef.current = JSON.stringify(
          result.preview.unresolvedItems ?? result.preview.unresolved,
        );
        setChanged([]);
        setDetailsOpen(true);
        setError("");
        return;
      }
      await load().catch(() => {});
      if (result.code === "invalid-scope" || result.code === "tracker-unavailable") {
        setError({ key: "eligibilityChanged" });
        return;
      }
      if (result.code === "proposals-changed" && Array.isArray(result.proposals)) {
        const proposals = result.proposals as Proposal[];
        setDetailsOpen(true);
        setChanged(
          ((result.groups as Group[] | undefined) ?? proposals)
            .filter(
              (proposal) =>
                !(current.groups ?? current.proposals).some(
                  (old) => old.path === proposal.path && old.hash === proposal.hash,
                ),
            )
            .map(({ path }) => path),
        );
        setPreview((old) =>
          old
            ? {
                ...old,
                proposals,
                groups: result.groups ?? old.groups,
                progress: result.progress ?? old.progress,
              }
            : old,
        );
        setError({ key: "changed" });
        return;
      }
      if (result.code === "unresolved-unconfirmed") {
        setDetailsOpen(true);
        setPreview((old) =>
          old
            ? {
                ...old,
                unresolved: result.unresolved,
                unresolvedItems: result.unresolvedItems ?? old.unresolvedItems,
                progress: result.progress ?? old.progress,
              }
            : old,
        );
        setConfirmed(false);
        return;
      }
      if (result.code === "cleanup-blocked") {
        setPreview((old) =>
          old
            ? {
                ...old,
                cleanupReason: result.cleanupReason,
                progress: result.progress ?? old.progress,
              }
            : old,
        );
        return;
      }
      if (result.progress) setPreview((old) => (old ? { ...old, progress: result.progress } : old));
      if (result.code === "approval-failed")
        setRefusal({ reason: result.reason, conditions: result.conditions });
      if (result.code === "memory-file-conflict") {
        setConflictPath(String(result.path ?? ""));
        setError({ key: "memoryConflict" });
        return;
      }
      setError({ key: result.code === "no-checkpoint" ? "noCheckpoint" : "failedClose" });
    } catch {
      setError({ key: "failedClose" });
    } finally {
      loadVersion.current++;
      closingRef.current = false;
      setClosing(false);
      setBusy(false);
    }
  }
  if (complete) return null;
  const steps = preview?.progress?.steps.map((step) =>
    preview.canClose && step.id === "handoff" && step.error === "finish-in-progress"
      ? { ...step, status: "done" as const, error: undefined }
      : step,
  );
  const failedStep = steps?.find((step) => step.status === "failed");
  const failed = !!failedStep && !changed.length;
  const reasonCondition = refusal?.conditions?.find(
    (condition) =>
      !condition.ready &&
      (typeof condition.action === "string" ? condition.action : condition.action.text) ===
        refusal.reason,
  );
  const recovery = !!preview?.recoveryCleanupReason;
  const stepMessage =
    failedStep &&
    (failedStep.error === "memory-file-conflict"
      ? error || labels.memoryConflict(preview?.progress?.errorPath ?? "")
      : failedStep.error === "cleanup-blocked"
        ? labels.cleanupBlocked
        : failedStep.error === "no-checkpoint"
          ? labels.noCheckpoint
          : failedStep.error === "proposals-changed"
            ? labels.changed
            : failedStep.id === "handoff"
              ? labels.handoffFailed
              : failedStep.id === "checkpoint"
                ? labels.checkpointFailed
                : failedStep.id === "memory"
                  ? labels.memoryFailed
                  : labels.approvalFailed);
  const stage = workflow.stages[stageIndex];
  const isReview = stage?.gate === "evidence";
  const requirements = (preview?.requirements ?? []).filter(
    ({ id, ready }) => isReview || (!ready && id !== "memory"),
  );
  const pending = requirements.filter((condition) => !condition.ready);
  // Closing can decide the proposals in this preview, but cannot clear other memory blockers.
  const metConditions = requirements.filter((condition) => condition.ready);
  const report =
    isReview && item.stints ? latestReviewStint(item.stints, item.stage)?.findings : undefined;
  const reportMissing =
    isReview &&
    (item.reviewRound?.reason === "report-invalid" ||
      pending.some(({ id, label }) => id === "review" && label.code === "gate.findingsMissing"));
  const staleReport = report && evidenceStale(item, report.commit);
  const checks = item.checkCommands ? configuredChecks(item) : (item.checks ?? []);
  const checking =
    item.checkExecution?.endedAt === null ||
    checks.some((check) => check?.status === "pending" || check?.status === "running");
  const staleChecks =
    !!item.headCommit && checks.some((check) => check && evidenceStale(item, check.commit));
  const missingCheck = checks.find((check) => check?.notRun === "command-missing");
  const notRunCount = checks.filter((check) => !check || check.status === "not-run").length;
  const checkMessage = missingCheck
    ? missingCheck.missingCommand
      ? t.review.checks.commandMissing(missingCheck.missingCommand)
      : t.review.checks.checkStartFailed
    : notRunCount
      ? labels.notRunCount(notRunCount)
      : checking
        ? labels.checksRunning
        : checks.some((check) => check?.status === "cancelled")
          ? labels.checksInterrupted
          : checks.some((check) => check?.status === "failed")
            ? labels.checksFailed
            : !checks.length || checks.includes(undefined)
              ? labels.checksMissing
              : undefined;
  // Missing results also fail freshness. Only ask for a new review if the report itself is stale.
  const unmetConditions = pending.filter(({ id }) => {
    if (id === "findings" && (reportMissing || (isReview && !!report?.findings))) return false;
    if (
      id === "freshness" &&
      !item.reviewEvidenceError &&
      !staleReport &&
      !staleChecks &&
      (reportMissing || checking || checks.includes(undefined))
    )
      return false;
    return true;
  });
  // The paragraph at the top already covers the checks.
  const reviewConditions = unmetConditions.filter(
    ({ id }) => !isReview || id !== "checks" || !report?.findings,
  );
  const refreshing = lastRefreshKey.current !== refreshKey;
  const locked = busy || !!active || checking || !!state.githubReadOnly || !!item.gateWriteActive;
  const openReview = remainingReview({ ...item, reviewDecisions: findingDecisions });
  const openIds = new Set(openReview.findings.map(({ id }) => id));
  const findings =
    isReview && !reportMissing && !staleReport && item.stints
      ? reviewFindings(item.stints, findingDecisions, item, item.stage).findings.filter(
          (finding) => !finding.historical && openIds.has(finding.id),
        )
      : [];
  const standing = reviewStanding(item.stints ?? [], findingDecisions, item.stage);
  const selectedFindings = findings.filter(({ id }) => !excludedFindings.includes(id));
  const selectedIds = [
    ...selectedFindings.map(({ id }) => id),
    ...selectedFollowUps.filter((id) => standing.followUps.some((finding) => finding.id === id)),
  ];
  const selectedForAcceptance = [
    ...selectedFindings,
    ...standing.followUps.filter(({ id }) => selectedIds.includes(id)),
  ];
  const canSendFindings =
    isReview &&
    (findings.length > 0 || selectedIds.length > 0) &&
    item.sendBackReason !== "no-implementation-stage" &&
    item.reviewRound?.reason !== "checkpoint-moved";
  const recommendChecks =
    isReview &&
    !canSendFindings &&
    !findings.length &&
    item.reviewRound?.reason !== "checkpoint-moved" &&
    pending.some(({ id }) => id === "checks");
  const implementationStage = workflow.stages.find((entry) => entry.column === "implement");
  const chosenFixAgent = implementationStage && item.stages?.[implementationStage.id]?.agent;
  const fixAgentName = agentName(
    implementationStage && state.workflows?.[item.workflow]
      ? stageAgent(
          { ...item, stages: item.stages ?? {} },
          implementationStage.id,
          state.agents ?? [],
          state.workflows,
        )
      : (typeof chosenFixAgent === "string" && chosenFixAgent) ||
          implementationStage?.agent ||
          workflow.defaultAgent,
    state.agents ?? [],
  );
  const risks = isReview ? openReview.risks : [];
  const remaining = findings.length + risks.length;
  const actionable = (id: string) =>
    (id === "findings" && findings.length > 0) || (id === "risky-paths" && risks.length > 0);
  const unmet = pending.some(
    ({ id }) =>
      !actionable(id) &&
      (id !== "memory" || (!preview?.proposals.length && !preview?.groups?.length)),
  );
  const references =
    (findings.length || standing.followUps.length) && item.stages
      ? reviewRounds(gateStints(item, state.workflows), true).references
      : undefined;
  const failedChecks = failedChecksForApproval(item);
  const canApproveFailed =
    isReview &&
    pending.some(({ id }) => id === "checks") &&
    pending.every(({ id }) => id === "checks" || actionable(id)) &&
    failedChecks.length > 0 &&
    !refreshing &&
    !checking &&
    !staleReport &&
    !staleChecks &&
    !reportMissing &&
    !item.reviewEvidenceError &&
    !item.gateWriteActive &&
    !preview?.proposals.length &&
    preview?.canClose !== false &&
    (confirmed || (!preview?.unresolved && !preview?.unresolvedItems?.length)) &&
    !active &&
    !state.githubReadOnly &&
    !preview?.blockers.length &&
    !preview?.cleanupReason &&
    !preview?.recoveryCleanupReason;
  const failedNames = checks
    .filter((check) => check?.status === "failed")
    .map((check) => check!.name)
    .join(", ");
  const checkSummary = missingCheck
    ? checkMessage
    : checking
      ? labels.checksRunning
      : failedNames
        ? labels.failedCheckSummary(
            checks.filter((check) => check?.status === "failed").length,
            failedNames,
          )
        : notRunCount
          ? labels.checksNotRunSummary
          : checkMessage;
  const title = remaining
    ? labels.approveAll(nextName)
    : canApproveFailed
      ? labels.approveFailed
      : defaultTitle;
  const readyTitle =
    stage?.column === "implement" &&
    item.stints?.some((stint) => stint.stage === item.stage && stint.ticket !== null)
      ? labels.implementationReady
      : labels.ready(stage ? stageName(workflow, stage, t) : "");
  const nextStep =
    item.activeStint?.handoff?.nextStep ??
    item.stints?.find((stint) => stint.stage === item.stage && stint.handoff)?.handoff?.nextStep;
  const blockers = preview?.blockers ?? [];
  const unresolvedItems = preview?.unresolvedItems ?? [];
  const multiUnresolved =
    unresolvedItems.length > 1 ||
    (unresolvedItems.length > 0 && (attributeStints || !preview?.unresolved));
  const showConfirmationReason =
    (!!preview?.unresolved || unresolvedItems.length > 0) && !confirmed;
  const files: Group[] =
    preview?.groups ??
    (preview?.proposals ?? []).map((proposal) => ({ ...proposal, proposals: [proposal] }));
  const stintLabel = (stintId: string) => {
    const stint = item.stints?.find((entry) => entry.id === stintId);
    return sourceLabel(
      t,
      stint?.ticket,
      stint?.ticket != null && !ticketResults ? undefined : stintId,
      !!item.github,
      !!(ticketResults && stint?.cause?.ticketResolution),
    );
  };
  const hasDetails =
    recovery ||
    (!!preview &&
      (!!files.length ||
        !!preview.unresolved ||
        !!unresolvedItems.length ||
        !!requirements.length));
  const description = recovery
    ? labels.recoveryCleanupBlocked
    : failed
      ? stepMessage
      : (reviewChanged ? labels.reviewChanged : error) ||
        (state.githubReadOnly
          ? labels.readOnly
          : !preview && (expanded || busy)
            ? labels.loading
            : active && active.stage === item.stage && active.waiting
              ? undefined
              : nextStep);
  const pendingDecisions = files.length > 0 || showConfirmationReason;
  const detailsVisible = expanded && detailsOpen;
  function showDetails() {
    setExpanded(true);
    setDetailsOpen(true);
    onSelect?.();
  }
  function conditionAction(condition: (typeof requirements)[number]) {
    if (canSendFindings && condition.id === "findings") return null;
    if (recommendChecks && condition.id === "checks") return null;
    if (condition.id === "checks" || (condition.id === "freshness" && staleChecks)) {
      if (
        checking ||
        active ||
        item.checkCommands?.length === 0 ||
        item.reviewEvidenceError ||
        (condition.id === "freshness" && unmetConditions.some(({ id }) => id === "checks"))
      )
        return null;
      return (
        <Button size="xs" variant="outline" disabled={locked} onClick={() => void runChecks()}>
          {t.review.checks.run}
        </Button>
      );
    }
    if (condition.id === "memory") {
      if (!files.length) return null;
      return (
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            showDetails();
            proposalsRef.current?.querySelector<HTMLInputElement>("input[type=checkbox]")?.focus();
          }}
        >
          {labels.proposals}
        </Button>
      );
    }
    if (
      !isReview ||
      condition.id === "review" ||
      (condition.id === "freshness" && (staleReport || reportMissing || !!item.reviewEvidenceError))
    )
      return null;
    return (
      <Button
        size="xs"
        variant="outline"
        onClick={() => {
          state.setReviewTarget?.(condition.id === "risky-paths" ? "risky-paths" : "findings");
          state.setReviewOpen(true);
        }}
      >
        {t.stints.openReview}
      </Button>
    );
  }
  const scopedTickets = stage?.gate === "tickets" && nextChoice?.ticket !== undefined;
  const approvalDisabled =
    busy ||
    unreadable ||
    (nextChoice?.ticket !== undefined && (!order.length || choice.stale)) ||
    !preview ||
    state.githubReadOnly ||
    (recovery
      ? !item.activeStint
      : (isReview && (refreshing || checking || reportMissing)) ||
        blockers.length > 0 ||
        (unmet && !canApproveFailed));
  const actions = (
    <ComposerBanner.Actions
      data-request-actions
      className={
        isReview
          ? "ms-9 mt-3 shrink-0 flex flex-wrap justify-start sm:ms-8 sm:justify-end"
          : undefined
      }
    >
      {isReview && (findings.length > 0 || standing.followUps.length > 0) && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="order-3 sm:order-1"
            onClick={() => setShowFixNote(!showFixNote)}
          >
            {t.review.findings.addNote}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={cn("order-3 sm:order-1", !(expanded && hasDetails) && "sm:me-auto")}
            disabled={locked || !selectedForAcceptance.length}
            onClick={() => {
              setFindingReason("");
              setAcceptingFinding(selectedForAcceptance[0]);
            }}
          >
            {t.review.findings.acceptSelected}
          </Button>
        </>
      )}
      {pager}
      {recommendChecks && (
        <Button
          size="sm"
          variant="primary"
          className="order-1 w-full sm:order-last sm:w-auto"
          disabled={locked || item.checkCommands?.length === 0}
          onClick={() => void runChecks()}
        >
          {!checks.some(
            (check) =>
              check && !check.notRun && (!item.headCommit || !evidenceStale(item, check.commit)),
          )
            ? t.review.findings.runChecks
            : t.review.findings.runAgain}
        </Button>
      )}
      {canSendFindings && (
        <Button
          size="sm"
          variant="primary"
          className="order-1 w-full sm:order-last sm:w-auto"
          disabled={locked || !selectedIds.length}
          title={!selectedIds.length ? t.review.findings.selectReason : undefined}
          onClick={() =>
            void decideFinding("send-back", {
              ids: selectedIds,
              reason: fixNote,
            })
          }
        >
          {selectedFindings.length === findings.length &&
          selectedIds.length === findings.length &&
          findings.length > 1
            ? t.review.findings.sendAll(findings.length, fixAgentName)
            : t.review.findings.sendSelected(selectedIds.length, fixAgentName)}
        </Button>
      )}
      {item.reviewRound?.reason === "checkpoint-moved" && (
        <Button
          size="sm"
          variant="primary"
          className="order-1 w-full sm:order-last sm:w-auto"
          disabled={reviewingCurrent}
          onClick={() => {
            setReviewingCurrent(true);
            setReviewCurrentError("");
            void fetch(`/api/work-items/${encodeURIComponent(item.slug)}/review-current`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            })
              .then(async (response) => {
                if (!response.ok) {
                  const result = await response.json();
                  setReviewCurrentError(
                    result.code === "worktree-dirty"
                      ? t.coreText["checks.commitChanges"]
                      : t.conversation.nextStart.reviewCurrentFailed,
                  );
                }
              })
              .catch(() => setReviewCurrentError(t.conversation.actionFailed))
              .finally(() => setReviewingCurrent(false));
          }}
        >
          {reviewingCurrent
            ? t.conversation.nextStart.reviewingCurrent
            : t.conversation.nextStart.reviewCurrent}
        </Button>
      )}
      {reviewCurrentError && <p role="alert">{reviewCurrentError}</p>}
      {item.reviewRound?.reason !== "checkpoint-moved" &&
        !(canSendFindings && findings.length > 0) &&
        !reportMissing &&
        !active &&
        !item.conflictMerge &&
        item.sequence?.state !== "paused" &&
        !nextStartPreventsManualStart(item.nextStart, item.reviewRound) &&
        (state.showStageAction || state.nextTicket) && (
          <div
            className={cn(
              "[&_.brief-action]:mb-0 [&_.brief-action>button]:border [&_.brief-action>button]:border-input [&_.brief-action>button]:bg-background [&_.brief-action>button]:text-foreground",
              isReview && "order-2 w-full sm:w-auto [&_button]:w-full",
            )}
          >
            {state.nextTicket ? (
              <TicketBriefPreview
                hideCaption
                item={item}
                ticket={state.nextTicket}
                workflows={state.workflows}
                githubReadOnly={state.githubReadOnly}
                conversational
              />
            ) : (
              <StageBriefPreview
                hideCaption
                item={item}
                workflows={state.workflows}
                agents={state.agents}
                githubReadOnly={state.githubReadOnly}
                conversational
              />
            )}
          </div>
        )}
      {expanded && hasDetails && (
        <Button
          variant="ghost"
          size="sm"
          className="order-3 sm:order-1 sm:me-auto"
          aria-expanded={recovery ? recoveryDetails : detailsOpen}
          onClick={() =>
            recovery ? setRecoveryDetails(!recoveryDetails) : setDetailsOpen(!detailsOpen)
          }
        >
          {labels.recoveryDetails} {!!files.length && !recovery && files.length} <ChevronDown />
        </Button>
      )}
      {!preview && error && item.reviewRound?.reason !== "checkpoint-moved" ? (
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setError("");
            void load(undefined, () => {
              lastRefreshKey.current = refreshKey;
            }).catch(() => setError({ key: "loadFailed" }));
          }}
        >
          {labels.retry}
        </Button>
      ) : item.reviewRound?.reason === "checkpoint-moved" && approvalDisabled ? null : (
        <Button
          size="sm"
          variant={
            item.reviewRound?.reason === "checkpoint-moved" ||
            canSendFindings ||
            recommendChecks ||
            approvalDisabled
              ? "outline"
              : "primary"
          }
          className={
            isReview
              ? `${canSendFindings || recommendChecks || item.reviewRound?.reason === "checkpoint-moved" ? "order-2 sm:order-2" : "order-1 sm:order-last"} h-auto min-h-7 w-full whitespace-normal sm:w-auto`
              : "h-auto min-h-7 whitespace-normal"
          }
          disabled={approvalDisabled}
          onClick={() => {
            if (recovery) void retryRecovery();
            else if (pendingDecisions && !detailsVisible) showDetails();
            else if (canApproveFailed) {
              setExceptionFor(refreshKey);
            } else {
              if (showConfirmationReason) setConfirmed(true);
              void close(preview, confirmed || showConfirmationReason);
            }
          }}
        >
          {recovery ? (
            labels.retryRecovery
          ) : failed ? (
            labels.retry
          ) : showConfirmationReason && detailsVisible && !nextAgent ? (
            labels.confirmApprove
          ) : (
            <>
              {nextAgent && (
                <AgentIcon agent={nextAgent} name={agentName(nextAgent, state.agents)} />
              )}
              {title}
            </>
          )}
        </Button>
      )}
    </ComposerBanner.Actions>
  );
  const banner = (
    <ComposerBanner.Root
      variant={failed || recovery || (!!error && !preview) ? "error" : "warning"}
      detached={!active}
      className={
        isReview
          ? `min-h-0 flex-1 ${active ? "pb-[calc(var(--composer-banner-padding-block)+var(--banner-overlap))] after:h-0" : ""}`
          : !active
            ? "w-full"
            : undefined
      }
      density="spacious"
      role="region"
      data-gate-card
      data-ticket-scope={scopedTickets || undefined}
      aria-label={title}
    >
      <ComposerBanner.Row
        layout="approval"
        className={
          (stage?.gate === "tickets" && !scopedTickets) || stage?.gate === "spec"
            ? // The output below scrolls with the dock; the decision stays in reach.
              "sticky top-0 z-10 -mx-3 -mt-3 w-auto rounded-t-2xl bg-card bg-linear-to-b from-(--chat-composer-attached-tint) to-(--chat-composer-attached-tint) px-3 pt-3 pb-2"
            : undefined
        }
      >
        <ComposerBanner.Icon className={failed || recovery ? "text-destructive" : undefined}>
          {busy || (!preview && expanded && !error) ? (
            <LoaderCircle className="animate-spin" />
          ) : failed || recovery || (error && !preview) ? (
            <CircleAlert />
          ) : (
            <ShieldCheck />
          )}
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-0.5">
          <span className="text-base font-medium text-foreground">
            {closing ? (
              labels.closing
            ) : recovery ? (
              labels.recoveryTitle
            ) : failed && !recovery ? (
              labels.approvalDidNotFinish
            ) : !expanded ? (
              <button
                type="button"
                aria-expanded="false"
                onClick={() => {
                  setExpanded(true);
                  onSelect?.();
                }}
              >
                {readyTitle}
              </button>
            ) : (
              readyTitle
            )}
          </span>
          {nextChoice?.ticket !== undefined && (
            <TicketScopeChoice choice={choice} local={!item.github} t={t} />
          )}
          {paused?.state === "paused" && (
            <span role="alert">
              {t.conversation.sequence.withFix(sequenceMessage(paused, t.conversation.sequence))}
            </span>
          )}
          {active && active.stage === item.stage && active.waiting && (
            <MessageExcerpt stint={active} label={t.conversation.viewFullMessage} />
          )}
          {!!remaining && !isReview && (
            <span className="text-muted-foreground">
              {labels.acceptsRemaining(findings.length, risks.length)}
            </span>
          )}
          {(!isReview ||
            reportMissing ||
            reviewChanged ||
            !!error ||
            failed ||
            recovery ||
            state.githubReadOnly) &&
            ((!blockers.length && !unmet) ||
              recovery ||
              failed ||
              error ||
              state.githubReadOnly) && (
              <span
                role={failed || recovery || error ? "alert" : undefined}
                className={
                  failed || recovery || error
                    ? "w-full whitespace-pre-wrap break-words text-muted-foreground"
                    : "min-h-4 w-full truncate text-muted-foreground"
                }
                title={description}
                data-truncate={description && !failed && !recovery && !error ? "" : undefined}
              >
                {description}
                {failedStep?.error === "approval-failed" && refusal && (
                  <span className="block">
                    {refusal.reason && !reasonCondition && (
                      <span className="block">{eventError(undefined, refusal.reason, t)}</span>
                    )}
                    {refusal.conditions
                      ?.filter((condition) => !condition.ready)
                      .map((condition) => (
                        <span key={condition.id} className="block">
                          {conditionText(condition.label, condition.labelMessage, t)}:{" "}
                          {conditionText(condition.action, condition.actionMessage, t)}
                        </span>
                      ))}
                  </span>
                )}
                {failedStep?.error === "cleanup-blocked" && preview?.cleanupReason && (
                  <span className="block whitespace-pre-wrap break-words">
                    {preview.cleanupReason}
                  </span>
                )}
              </span>
            )}
          {isReview && report?.findings && !reportMissing && (
            <ReviewOutcome
              part="summary"
              recommendation={
                item.reviewRound?.reason === "checkpoint-moved"
                  ? t.review.findings.recommendReview
                  : canSendFindings
                    ? t.review.findings.sendRecommendation(fixAgentName, findings.length)
                    : recommendChecks
                      ? checkSummary
                      : t.review.findings.recommendApprove
              }
              checksAlsoFailed={
                findings.length && failedNames ? labels.checksAlsoFailed(failedNames) : undefined
              }
              locked={locked}
              references={
                new Map(
                  standing.followUps.map((finding) => {
                    const ref = references?.get(finding.id);
                    return [
                      finding.id,
                      ref
                        ? t.conversation.reviewRound.reference(ref.round, ref.number)
                        : finding.id,
                    ];
                  }),
                )
              }
              open={findings}
              followUps={standing.followUps}
              earlier={standing.earlier}
              limited={item.reviewRound?.reason === "fix-limit"}
              selected={selectedFollowUps}
              onSelect={(id, checked) =>
                setSelectedFollowUps((old) =>
                  checked ? [...old, id] : old.filter((entry) => entry !== id),
                )
              }
            >
              {!recovery && findings.length > 0 && (
                <FindingChoices
                  hideControls
                  findings={findings}
                  selectedFindings={selectedForAcceptance}
                  excludedFindings={excludedFindings}
                  setExcludedFindings={setExcludedFindings}
                  locked={locked}
                  setFindingReason={setFindingReason}
                  setAcceptingFinding={setAcceptingFinding}
                  showFixNote={showFixNote}
                  setShowFixNote={setShowFixNote}
                  fixNote={fixNote}
                  setFixNote={setFixNote}
                  references={
                    new Map(
                      findings.map((finding) => {
                        const ref = references?.get(finding.id);
                        return [
                          finding.id,
                          ref
                            ? t.conversation.reviewRound.reference(ref.round, ref.number)
                            : finding.id,
                        ];
                      }),
                    )
                  }
                />
              )}
            </ReviewOutcome>
          )}
          {isReview && item.reviewRound?.phase === "waiting" && <ReviewRound state={state} />}
          {!detailsVisible && pendingDecisions && (
            <InlineButton tone="muted" onClick={showDetails}>
              {labels.decisions(
                files.length,
                unresolvedItems.length || Number(!!preview?.unresolved),
              )}
            </InlineButton>
          )}
          {showConfirmationReason && detailsVisible && <span>{labels.confirmNeeded}</span>}

          {!isReview && unmet && !detailsVisible && (
            <span className="w-full break-words text-muted-foreground">
              {labels.approvalBlocked(
                unmetConditions
                  .map((condition) => renderCoreText(condition.label, condition.label.text, t))
                  .join(", "),
              )}
            </span>
          )}
          {reportMissing && !active && state.workflows && (
            <StageBriefPreview
              item={item}
              workflows={state.workflows}
              agents={state.agents}
              githubReadOnly={state.githubReadOnly}
              conversational
            />
          )}
          {isReview && item.reviewRound?.reason === "automatic-fix-unrecorded" && (
            <InlineButton
              tone="muted"
              onClick={() => {
                state.setReviewTarget?.("findings");
                state.setReviewOpen(true);
              }}
            >
              {t.review.diff.sendBack}
            </InlineButton>
          )}
          {!recovery &&
            blockers.map((code) => {
              const kind =
                code === "permission-pending"
                  ? "permission"
                  : code === "question-pending"
                    ? "question"
                    : code === "reply-queued"
                      ? "reply"
                      : code === "agent-working"
                        ? "working"
                        : null;
              const text =
                kind === "permission"
                  ? labels.permission
                  : kind === "question"
                    ? labels.question
                    : kind === "reply"
                      ? labels.queued
                      : kind === "working"
                        ? labels.working
                        : code === "checkpoint-missing"
                          ? labels.noCheckpoint
                          : code === "handoff-missing"
                            ? t.coreText["gate.handoffMissing"]
                            : code === "worktree-unavailable"
                              ? t.coreText["server.worktreeUnavailable"]
                              : code === "no-stage-stint" || code === "stint-not-ended"
                                ? t.coreText["gate.stintUnfinished"]
                                : labels.blocked;
              return (
                <span key={code} className="text-muted-foreground">
                  {text}{" "}
                  {kind && (
                    <InlineButton tone="muted" onClick={() => onJump(kind)}>
                      {labels.jump}
                    </InlineButton>
                  )}
                </span>
              );
            })}
        </ComposerBanner.Content>
        {!isReview && actions}
      </ComposerBanner.Row>
      <div className={isReview ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : "contents"}>
        {isReview &&
          report?.findings &&
          !reportMissing &&
          (findings.length > 0 || standing.followUps.length > 0 || standing.earlier.length > 0) && (
            <div className="ps-9 sm:ps-8">
              <ReviewOutcome
                part="details"
                recommendation={
                  item.reviewRound?.reason === "checkpoint-moved"
                    ? t.review.findings.recommendReview
                    : canSendFindings
                      ? t.review.findings.sendRecommendation(fixAgentName, findings.length)
                      : recommendChecks
                        ? t.review.findings.recommendChecks
                        : t.review.findings.recommendApprove
                }
                locked={locked}
                references={
                  new Map(
                    standing.followUps.map((finding) => {
                      const ref = references?.get(finding.id);
                      return [
                        finding.id,
                        ref
                          ? t.conversation.reviewRound.reference(ref.round, ref.number)
                          : finding.id,
                      ];
                    }),
                  )
                }
                open={findings}
                followUps={standing.followUps}
                earlier={standing.earlier}
                limited={item.reviewRound?.reason === "fix-limit"}
                selected={selectedFollowUps}
                onSelect={(id, checked) =>
                  setSelectedFollowUps((old) =>
                    checked ? [...old, id] : old.filter((entry) => entry !== id),
                  )
                }
              >
                {!recovery && findings.length > 0 && (
                  <FindingChoices
                    hideControls
                    findings={findings}
                    selectedFindings={selectedForAcceptance}
                    excludedFindings={excludedFindings}
                    setExcludedFindings={setExcludedFindings}
                    locked={locked}
                    setFindingReason={setFindingReason}
                    setAcceptingFinding={setAcceptingFinding}
                    showFixNote={showFixNote}
                    setShowFixNote={setShowFixNote}
                    fixNote={fixNote}
                    setFixNote={setFixNote}
                    references={
                      new Map(
                        findings.map((finding) => {
                          const ref = references?.get(finding.id);
                          return [
                            finding.id,
                            ref
                              ? t.conversation.reviewRound.reference(ref.round, ref.number)
                              : finding.id,
                          ];
                        }),
                      )
                    }
                  />
                )}
              </ReviewOutcome>
            </div>
          )}
        {/* The scope and message can fill the dock. Scroll the list independently so
          a sticky decision row cannot cover the tickets on narrow screens. */}
        {scopedTickets ? (
          <div className="max-h-36 overflow-y-auto sm:max-h-56">
            <StageOutput state={state} />
          </div>
        ) : (
          <StageOutput state={state} />
        )}
        {exceptionFor && (
          <ApproveFailedChecks
            slug={item.slug}
            open={exceptionFor === refreshKey || closing || !!error}
            onOpenChange={(open) => {
              if (!open) setExceptionFor(undefined);
            }}
            checks={checks.filter(
              (check): check is NonNullable<typeof check> => !!check && check.status === "failed",
            )}
            total={checks.length}
            findings={findings.length}
            busy={closing}
            error={error || (reviewChanged ? labels.reviewChanged : "")}
            t={t}
            onApprove={(reason) => void close(preview, confirmed, reason)}
            onRun={() => {
              setExceptionFor(undefined);
              void runChecks();
            }}
          />
        )}
        <Dialog
          open={
            !!acceptingFinding && selectedForAcceptance.some(({ id }) => id === acceptingFinding.id)
          }
          onOpenChange={(open) => {
            if (!open) setAcceptingFinding(null);
          }}
        >
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>{t.review.findings.acceptCount(selectedForAcceptance.length)}</DialogTitle>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {selectedForAcceptance.map((finding) => (
                <li key={finding.id}>{finding.title}</li>
              ))}
            </ul>
            <form
              className="mt-4 grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!acceptingFinding || locked || !findingReason.trim()) return;
                void decideFinding("decision", {
                  ids: selectedIds,
                  status: "accepted",
                  reason: findingReason.trim(),
                }).then((ok) => {
                  if (ok) setAcceptingFinding(null);
                });
              }}
            >
              <label className="grid gap-2">
                {t.review.findings.reason}
                <textarea
                  required
                  className="min-h-20 rounded-sm border border-border bg-background p-2"
                  value={findingReason}
                  onChange={(event) => setFindingReason(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <DialogClose asChild>
                  <Button type="button" disabled={busy}>
                    {t.review.findings.cancel}
                  </Button>
                </DialogClose>
                {error && <p role="alert">{error}</p>}
                <Button type="submit" variant="primary" disabled={locked || !findingReason.trim()}>
                  {t.review.findings.save}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        {!recovery && steps && (
          <ol
            data-close-progress
            className="flex flex-wrap gap-x-3 gap-y-1 ps-9 pt-2 sm:ps-8"
            aria-live="polite"
          >
            {steps.map((step) => (
              <li key={step.id} className="inline-flex items-center gap-1">
                {step.status === "done" ? (
                  <CircleCheck className="size-3.5 text-success-foreground" />
                ) : step.status === "failed" ? (
                  <CircleAlert className="size-3.5 text-destructive" />
                ) : closing && steps.find((entry) => entry.status !== "done")?.id === step.id ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Circle className="size-3.5" />
                )}
                {labels[step.id]} <span className="sr-only">{labels[step.status]}</span>
              </li>
            ))}
          </ol>
        )}
        {!recovery &&
          steps
            ?.filter((step) => step.error && step !== failedStep)
            .map((step) => (
              <p key={step.id} role="alert" className="ps-9 sm:ps-8">
                {step.error === "cleanup-blocked"
                  ? labels.cleanupBlocked
                  : step.error === "no-checkpoint"
                    ? labels.noCheckpoint
                    : step.error === "proposals-changed"
                      ? labels.changed
                      : step.id === "handoff"
                        ? labels.handoffFailed
                        : step.id === "checkpoint"
                          ? labels.checkpointFailed
                          : step.id === "memory"
                            ? labels.memoryFailed
                            : labels.approvalFailed}
              </p>
            ))}
        {recovery && (
          <pre hidden={!recoveryDetails} className="whitespace-pre-wrap break-words">
            {preview?.recoveryCleanupReason &&
              eventError(undefined, preview.recoveryCleanupReason, t)}
          </pre>
        )}
        {recovery && error && <p role="alert">{error}</p>}
        {isReview &&
          checks.some(
            (check) => check?.retry?.status === "passed" || check?.retry?.status === "running",
          ) && (
            <p className="ps-9 pt-2 text-xs text-muted-foreground sm:ps-8">
              {checks
                .filter(
                  (check) =>
                    check?.retry?.status === "passed" || check?.retry?.status === "running",
                )
                .map(
                  (check) =>
                    `${check?.name} ${check?.retry?.status === "running" ? t.review.checks.retrying : t.review.checks.passedOnRetry}`,
                )
                .join(" · ")}
            </p>
          )}
        {!recovery && (!!unmetConditions.length || (detailsVisible && !!metConditions.length)) && (
          <div aria-live="polite" className="space-y-1 ps-9 pt-2 wrap-anywhere sm:ps-8">
            {isReview && detailsVisible && reviewConditions.length > 0 && (
              <h4 className="text-xs font-medium text-muted-foreground">{labels.reviewEvidence}</h4>
            )}
            <ul className="space-y-1">
              {reviewConditions.map((condition) => {
                const message =
                  condition.id === "checks"
                    ? canApproveFailed
                      ? checkSummary
                      : checkMessage
                    : condition.id === "memory" && files.length
                      ? labels.decideMemory
                      : condition.id === "freshness"
                        ? item.reviewEvidenceError
                          ? t.review.checks.readError
                          : [staleReport && labels.staleReview, staleChecks && labels.staleChecks]
                              .filter(Boolean)
                              .join(" ")
                        : undefined;
                return (
                  <li
                    key={condition.id}
                    className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    {(detailsVisible || (isReview && condition.id !== "checks")) && (
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <CircleAlert className="size-3.5 shrink-0 text-attention-foreground" />
                        {renderCoreText(condition.label, condition.label.text, t)}
                      </span>
                    )}
                    {!(
                      !canApproveFailed &&
                      !missingCheck &&
                      !checking &&
                      (condition.label.code === "gate.checksFailedNames" ||
                        condition.label.code === "gate.checksFailedTests")
                    ) && (
                      <span
                        className={
                          canApproveFailed
                            ? "font-medium text-attention-foreground"
                            : "text-muted-foreground"
                        }
                      >
                        {actionable(condition.id)
                          ? labels.individualDecisions
                          : message || renderCoreText(condition.action, condition.action.text, t)}
                      </span>
                    )}
                    {conditionAction(condition)}
                    {condition.id === "checks" && !!missingCheck && notRunCount > 0 && (
                      <span className="text-muted-foreground">
                        {labels.notRunCount(notRunCount)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {detailsVisible && !!metConditions.length && (
              <details className="list-none [&>summary]:list-none">
                <summary>{labels.metConditions(metConditions.length)}</summary>
                <ul>
                  {metConditions.map((condition) => (
                    <li key={condition.id}>
                      {renderCoreText(condition.label, condition.label.text, t)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {!recovery && detailsVisible && preview && hasDetails && (
          <ComposerBanner.Scroll className="ps-9 pt-2 sm:ps-8">
            {risks.length > 0 && (
              <ul className="break-all">
                {risks.map((risk) => (
                  <li key={`${risk.path}:${risk.blob}`}>
                    <code>{risk.path}</code>
                  </li>
                ))}
              </ul>
            )}
            {files.length > 0 && (
              <div ref={proposalsRef}>
                <h4 className="text-xs font-medium text-muted-foreground">{labels.proposals}</h4>
                <ul className="space-y-1">
                  {files.map((group, index) => {
                    const proposal: Proposal = {
                      ...group,
                      kind:
                        group.kind ??
                        (group.before === null
                          ? "added"
                          : group.after === null
                            ? "deleted"
                            : "modified"),
                    };
                    return (
                      <li key={proposal.path} className="min-w-0">
                        <div className="flex min-w-0 items-start gap-2">
                          <Checkbox
                            id={`${id}-${index}`}
                            checked={decisions[proposal.path] !== "reject"}
                            disabled={busy}
                            className="mt-1.5"
                            onChange={(event) =>
                              setDecisions((old) => ({
                                ...old,
                                [proposal.path]: event.target.checked ? "accept" : "reject",
                              }))
                            }
                          />
                          <label htmlFor={`${id}-${index}`} className="sr-only">
                            {proposal.path}
                          </label>
                          <div className="min-w-0 flex-1">
                            <ProposalFile
                              proposal={proposal}
                              labels={labels}
                              secondary={
                                group.proposals.length > 1
                                  ? labels.groupCount(group.proposals.length)
                                  : undefined
                              }
                            >
                              {(group.proposals.length > 1 ||
                                (attributeStints && group.proposals[0]?.stintId)) &&
                                group.proposals.map((entry) => (
                                  <ProposalFile
                                    key={entry.stintId}
                                    proposal={entry}
                                    labels={labels}
                                    title={stintLabel(entry.stintId ?? "")}
                                  />
                                ))}
                            </ProposalFile>
                            {changed.includes(proposal.path) && (
                              <strong>{labels.newProposal}</strong>
                            )}
                          </div>
                        </div>
                        {decisions[proposal.path] === "reject" && (
                          <div className="pl-6">
                            <p>
                              {group.proposals.length > 1 ? labels.groupWarning : labels.warning}
                            </p>
                            {isReview &&
                              (group.rejectionChangesContent ?? group.before !== group.after) && (
                                <p>{labels.reviewStaleAfterReject}</p>
                              )}
                          </div>
                        )}
                        {isReview && unmet && group.proposals[0]?.stintId && (
                          <Button
                            size="xs"
                            variant="outline"
                            aria-label={`${labels.saveMemory} · ${group.path}`}
                            disabled={locked}
                            onClick={() => void saveMemory(group)}
                          >
                            {labels.saveMemory}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {(preview.unresolved || unresolvedItems.length > 0) && (
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-medium text-muted-foreground">{labels.confirmStep}</h4>
                {isReview && unmet && (
                  <label htmlFor={`${id}-confirm`} className="flex items-center gap-2">
                    <Checkbox
                      id={`${id}-confirm`}
                      checked={confirmed}
                      disabled={busy}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />
                    {labels.confirm}
                  </label>
                )}
                {multiUnresolved ? (
                  unresolvedItems.map((entry) => (
                    <div key={entry.stintId} className="space-y-2">
                      <span className="wrap-anywhere text-xs font-medium text-muted-foreground">
                        {stintLabel(entry.stintId)}
                      </span>
                      <Markdown className="text-foreground">{entry.unresolved}</Markdown>
                    </div>
                  ))
                ) : (
                  <Markdown className="text-foreground">
                    {preview.unresolved ?? unresolvedItems[0]?.unresolved ?? ""}
                  </Markdown>
                )}
              </div>
            )}
          </ComposerBanner.Scroll>
        )}
        {isReview && !!remaining && (
          <p className="ms-9 mt-3 border-t border-border pt-3 text-xs text-muted-foreground sm:ms-8">
            {t.review.findings.approvalWarning(findings.length, risks.length)}
          </p>
        )}
      </div>
      {isReview && showFixNote && (
        <label className="ms-9 mt-2 grid shrink-0 gap-1 sm:ms-8">
          {t.review.findings.noteForCodex}
          <textarea
            ref={fixNoteRef}
            className="w-full rounded-sm border border-border bg-background p-2"
            value={fixNote}
            onChange={(event) => setFixNote(event.target.value)}
          />
        </label>
      )}
      {isReview && actions}
    </ComposerBanner.Root>
  );
  return active ? (
    <ComposerBanner.Attachment className={isReview ? "min-h-0 flex-1" : undefined}>
      {banner}
    </ComposerBanner.Attachment>
  ) : (
    banner
  );
}
