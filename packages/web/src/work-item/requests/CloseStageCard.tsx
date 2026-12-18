// SPDX-License-Identifier: Apache-2.0
import { ReviewRound } from "./ReviewRound";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ShieldCheck,
  LoaderCircle,
  Circle,
  CircleCheck,
  CircleAlert,
  ChevronDown,
  FileText,
} from "lucide-react";
import { ComposerBanner } from "../ComposerBanner";
import { AgentIcon } from "../../ui/AgentIcon";
import { agentName } from "../../agent-name";
import { stageName } from "../../i18n/workflow-names";
import { Button, InlineButton } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "../../ui/Dialog";
import { Badge } from "../../ui/Badge";
import { Markdown } from "../../ui/Markdown";
import { unifiedLineDiff, type CoreText, type ReviewDecision } from "@stintwork/core";
import { readResponseJson, renderCoreText } from "../../i18n/language";
import { reviewFindings } from "../../ReviewFindings";
import { ReviewDiff } from "../../ReviewOverlay";
import { StageBriefPreview } from "../../BriefPreview";
import type { WorkItemDiff } from "@stintwork/git";
import type { DrawerState } from "../useDrawerState";
import { ticketOrder } from "./ticket-order";
import { TicketScopeChoice } from "./TicketScopeChoice";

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
  openRequest = false,
  pager,
}: {
  state: DrawerState;
  openRequest?: boolean;
  pager?: ReactNode;
  onJump: (kind: "permission" | "question" | "reply" | "working") => void;
  onSelect?: () => void;
}) {
  const { item, workflow, t } = state;
  const multipleStints =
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
  const [scope, setScope] = useState<"all" | "round" | "ticket">("all");
  const tickets = item.tickets ?? [];
  const { order, round } = ticketOrder(tickets);
  const number = (n: number) => String(n).padStart(2, "0");
  const numbers = round.map((ticket) => number(ticket.number)).join(", ");
  const nextAgent = nextChoice?.willStart && nextChoice.agent ? nextChoice.agent : null;
  const title = nextAgent
    ? nextChoice?.ticket === undefined
      ? t.conversation.nextStart.approve(nextName, agentName(nextAgent, state.agents))
      : scope === "all"
        ? t.conversation.nextStart.approveAll(order.length, agentName(nextAgent, state.agents))
        : scope === "round"
          ? t.conversation.nextStart.approveRound(numbers, agentName(nextAgent, state.agents))
          : t.conversation.nextStart.approveTicket(
              nextChoice.ticket,
              agentName(nextAgent, state.agents),
            )
    : labels.title(nextName);
  const [decisions, setDecisions] = useState<Record<string, "accept" | "reject">>({});
  const [confirmed, setConfirmed] = useState(false);
  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [exceptionReason, setExceptionReason] = useState("");
  const [acceptingFinding, setAcceptingFinding] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [findingReason, setFindingReason] = useState("");
  const [findingDecisions, setFindingDecisions] = useState<ReviewDecision[]>(
    item.reviewDecisions ?? [],
  );
  useEffect(() => setFindingDecisions(item.reviewDecisions ?? []), [item.reviewDecisions]);
  const confirmedItemsRef = useRef<string>();
  const [changed, setChanged] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [refusal, setRefusal] = useState<{
    reason?: string;
    conditions?: RefusalCondition[];
  }>();
  const proposalsRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const starting = useRef(false);
  const [complete, setComplete] = useState(false);
  const loadVersion = useRef(0);
  const lastRefreshKey = useRef<string>();
  const active = item.activeStint;
  const refreshKey = JSON.stringify({
    stage: item.stage,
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
    ]),
    memoryProposals: item.memoryProposals?.map((proposal) => [
      proposal.path,
      proposal.checkpointCommit,
    ]),
    checks: item.checks,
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
              (!(multipleStints || (data.unresolvedItems?.length ?? 0) > 1) &&
                !!data.progress?.unresolvedConfirmed),
          );
      }
      return data;
    },
    [url, labels.loadFailed, multipleStints],
  );
  useEffect(() => {
    if (
      (!expanded && workflow.stages[stageIndex]?.gate !== "evidence") ||
      busy ||
      complete ||
      lastRefreshKey.current === refreshKey
    )
      return;
    const controller = new AbortController();
    void load(controller.signal, () => {
      lastRefreshKey.current = refreshKey;
    }).catch(() => {
      if (!controller.signal.aborted) setError(labels.loadFailed);
    });
    return () => controller.abort();
  }, [expanded, busy, complete, refreshKey, load, labels.loadFailed, workflow, stageIndex]);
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
        setError(labels.recoveryFailed);
      }
      await load();
    } catch {
      setError(labels.recoveryFailed);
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
      if (!response.ok) throw new Error(labels.failedClose);
      await load();
    } catch {
      setError(labels.failedClose);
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
      setError(t.review.diff.updateError);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function close(current = preview, confirmation = confirmed, failedChecksReason?: string) {
    if (!current || busy) return;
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
          ...(nextChoice?.ticket === undefined
            ? {}
            : {
                scope:
                  scope === "ticket" ? { kind: scope, ticket: nextChoice.ticket } : { kind: scope },
              }),
          previewHashes: Object.fromEntries(
            (current.groups ?? current.proposals).map(({ path, hash }) => [path, hash]),
          ),
          unresolvedConfirmed: confirmation,
          ...(failedChecksReason ? { failedChecksReason } : {}),
          ...(confirmation &&
          current.unresolvedItems?.length &&
          (multipleStints || current.unresolvedItems.length > 1)
            ? { confirmedUnresolvedItems: current.unresolvedItems }
            : {}),
          ...(confirmation && current.unresolved
            ? { confirmedUnresolved: current.unresolved }
            : {}),
        }),
      });
      closingRef.current = false;
      setClosing(false);
      loadVersion.current++;
      const result = await response.json();
      if (response.ok) {
        setComplete(true);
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
        setError(labels.changed);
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
        setError(labels.memoryConflict(String(result.path ?? "")));
        return;
      }
      setError(result.code === "no-checkpoint" ? labels.noCheckpoint : labels.failedClose);
    } catch {
      setError(labels.failedClose);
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
  const requirements = isReview ? (preview?.requirements ?? []) : [];
  const unmet = requirements.some((condition) => !condition.ready && condition.id !== "memory");
  const unmetConditions = requirements.filter((condition) => !condition.ready);
  const metConditions = requirements.filter((condition) => condition.ready);
  const findings =
    isReview && item.stints
      ? reviewFindings(item.stints, findingDecisions, item, item.stage).findings.filter(
          (finding) => !finding.historical && finding.status === "open",
        )
      : [];
  const canApproveFailed =
    unmetConditions.length === 1 &&
    unmetConditions[0].id === "checks" &&
    !!item.checks?.some((check) => check.status === "failed") &&
    item.checks.every((check) => check.status === "failed" || check.status === "passed") &&
    item.checkExecution?.endedAt !== null &&
    !active &&
    !state.githubReadOnly &&
    !preview?.blockers.length &&
    !preview?.cleanupReason &&
    !preview?.recoveryCleanupReason;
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
    (unresolvedItems.length > 0 && (multipleStints || !preview?.unresolved));
  const showConfirmationReason =
    (!!preview?.unresolved || unresolvedItems.length > 0) && !confirmed;
  const files: Group[] =
    preview?.groups ??
    (preview?.proposals ?? []).map((proposal) => ({ ...proposal, proposals: [proposal] }));
  const stintLabel = (stintId: string) => {
    const stint = item.stints?.find((entry) => entry.id === stintId);
    return stint?.ticket != null
      ? labels.ticketLabel(String(stint.ticket).padStart(2, "0"))
      : labels.stintLabel(stintId);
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
      : error ||
        (state.githubReadOnly
          ? labels.readOnly
          : !preview && (expanded || busy)
            ? labels.loading
            : nextStep);
  function begin() {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    setError("");
    void load()
      .then(async (data) => {
        if (
          data.canClose === false ||
          data.cleanupReason ||
          data.recoveryCleanupReason ||
          data.blockers.length ||
          data.unresolved ||
          data.unresolvedItems?.length ||
          (isReview &&
            data.requirements?.some(
              (condition) => !condition.ready && condition.id !== "memory",
            )) ||
          data.proposals.length
        )
          setExpanded(true);
        else await close(data);
      })
      .catch(() => {
        setError(labels.loadFailed);
        setExpanded(true);
      })
      .finally(() => {
        starting.current = false;
        setBusy(false);
      });
  }
  const banner = (
    <ComposerBanner.Root
      variant={failed || recovery || (!!error && !preview) ? "error" : "warning"}
      detached={!active}
      className={!active ? "w-full" : undefined}
      density="spacious"
      role="region"
      aria-label={title}
    >
      <ComposerBanner.Row layout="approval">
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
            <TicketScopeChoice
              order={order}
              round={round}
              ticket={nextChoice.ticket}
              scope={scope}
              setScope={setScope}
              t={t}
            />
          )}
          {(!blockers.length || recovery || failed || error || state.githubReadOnly) && (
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
                    <span className="block">{refusal.reason}</span>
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
          {isReview && item.reviewRound?.phase === "waiting" && <ReviewRound state={state} />}
          {!expanded &&
            unmetConditions.map((firstUnmet) => (
              <span key={firstUnmet.id} className="w-full break-words text-muted-foreground">
                <span>
                  {firstUnmet.id === "checks"
                    ? item.checks?.some((check) => check.status === "cancelled")
                      ? labels.checksInterrupted
                      : item.checks?.some((check) => check.status === "failed")
                        ? labels.checksFailed
                        : !item.checks?.length
                          ? labels.checksMissing
                          : renderCoreText(firstUnmet.label, firstUnmet.label.text, t)
                    : renderCoreText(firstUnmet.label, firstUnmet.label.text, t)}
                </span>
                {" · "}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busy || (firstUnmet.id === "checks" && !!active)}
                  onClick={() => {
                    if (firstUnmet.id === "checks") void runChecks();
                    else if (firstUnmet.id === "memory") setExpanded(true);
                    else {
                      state.setReviewTarget?.(
                        firstUnmet.id === "risky-paths" ? "risky-paths" : "findings",
                      );
                      state.setReviewOpen(true);
                    }
                  }}
                >
                  {firstUnmet.id === "checks"
                    ? t.review.checks.run
                    : firstUnmet.id === "memory"
                      ? labels.proposals
                      : t.stints.openReview}
                </Button>
              </span>
            ))}
          {unmet && (
            <span className="w-full break-words text-muted-foreground">
              {labels.approvalBlocked(
                unmetConditions
                  .map((condition) => renderCoreText(condition.label, condition.label.text, t))
                  .join(", "),
              )}
            </span>
          )}
          {isReview && !active && item.reviewRound?.reason === "report-invalid" && (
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
        <ComposerBanner.Actions data-request-actions>
          {pager}
          {canApproveFailed && (
            <Button size="sm" disabled={busy} onClick={() => setExceptionOpen(true)}>
              {labels.approveFailed}
            </Button>
          )}
          {expanded && hasDetails && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={recovery ? recoveryDetails : detailsOpen}
              onClick={() =>
                recovery ? setRecoveryDetails(!recoveryDetails) : setDetailsOpen(!detailsOpen)
              }
            >
              {labels.recoveryDetails} {!!files.length && !recovery && files.length} <ChevronDown />
            </Button>
          )}
          {!preview && error ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setError("");
                void load().catch(() => setError(labels.loadFailed));
              }}
            >
              {labels.retry}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={
                busy ||
                (!preview && expanded) ||
                (!recovery && blockers.length > 0) ||
                (isReview && (!preview || unmet)) ||
                state.githubReadOnly
              }
              onClick={() => {
                if (recovery) void retryRecovery();
                else if (!expanded) begin();
                else if (!preview) begin();
                else {
                  if (showConfirmationReason) setConfirmed(true);
                  void close(preview, confirmed || showConfirmationReason);
                }
              }}
            >
              {recovery ? (
                labels.retryRecovery
              ) : failed ? (
                labels.retry
              ) : showConfirmationReason && !nextAgent ? (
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
      </ComposerBanner.Row>
      <Dialog open={exceptionOpen} onOpenChange={setExceptionOpen}>
        <DialogContent aria-describedby={`${id}-failed-description`}>
          <DialogTitle>{labels.approveFailedConfirm}</DialogTitle>
          <DialogDescription id={`${id}-failed-description`}>
            {labels.approveFailedDescription}
          </DialogDescription>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canApproveFailed || !exceptionReason.trim()) return;
              setExceptionOpen(false);
              void close(preview, confirmed, exceptionReason.trim());
            }}
          >
            <label className="grid gap-2">
              {labels.failedReason}
              <textarea
                required
                className="min-h-20 rounded-sm border border-border bg-background p-2"
                value={exceptionReason}
                onChange={(event) => setExceptionReason(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <DialogClose asChild>
                <Button type="button">{t.review.findings.cancel}</Button>
              </DialogClose>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !canApproveFailed || !exceptionReason.trim()}
              >
                {labels.approveFailedConfirm}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={acceptingFinding !== null}
        onOpenChange={(open) => {
          if (!open) setAcceptingFinding(null);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>{t.review.findings.accept}</DialogTitle>
          {acceptingFinding && <p className="mt-2 break-words">{acceptingFinding.title}</p>}
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!acceptingFinding || !findingReason.trim()) return;
              const findingId = acceptingFinding.id;
              void decideFinding("decision", {
                id: findingId,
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
              <Button type="submit" variant="primary" disabled={busy || !findingReason.trim()}>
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
          {preview?.recoveryCleanupReason}
        </pre>
      )}
      {recovery && error && <p role="alert">{error}</p>}
      {!recovery && expanded && preview && detailsOpen && hasDetails && (
        <ComposerBanner.Scroll className="ps-9 pt-2 sm:ps-8">
          {isReview && requirements.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-xs font-medium text-muted-foreground">{labels.reviewEvidence}</h4>
              <ul className="space-y-2">
                {unmetConditions.map((condition) => (
                  <li key={condition.id} className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {condition.ready ? (
                        <CircleCheck className="size-3.5 text-success-foreground" />
                      ) : (
                        <CircleAlert className="size-3.5 text-attention-foreground" />
                      )}
                      <span>{renderCoreText(condition.label, condition.label.text, t)}</span>
                      <span className="sr-only">
                        {condition.ready ? labels.done : labels.pending}
                      </span>
                      {!(condition.id === "review" && !active && state.workflows) && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={busy || (condition.id === "checks" && !!active)}
                          onClick={() => {
                            if (condition.id === "memory")
                              proposalsRef.current
                                ?.querySelector<HTMLInputElement>("input[type=checkbox]")
                                ?.focus();
                            else if (condition.id === "checks") void runChecks();
                            else {
                              state.setReviewTarget?.(
                                condition.id === "risky-paths" ? "risky-paths" : "findings",
                              );
                              state.setReviewOpen(true);
                            }
                          }}
                        >
                          {condition.id === "checks"
                            ? t.review.checks.run
                            : condition.id === "memory"
                              ? labels.proposals
                              : t.stints.openReview}
                        </Button>
                      )}
                    </div>
                    {!condition.ready && (
                      <div className="pl-5">
                        {condition.id === "checks" && (
                          <p className="text-muted-foreground">
                            {item.checks?.some((check) => check.status === "cancelled")
                              ? labels.checksInterrupted
                              : item.checks?.some((check) => check.status === "failed")
                                ? labels.checksFailed
                                : !item.checks?.length
                                  ? labels.checksMissing
                                  : renderCoreText(condition.action, condition.action.text, t)}
                          </p>
                        )}
                        {condition.id !== "checks" && (
                          <p className="text-muted-foreground">
                            {renderCoreText(condition.action, condition.action.text, t)}
                          </p>
                        )}
                        {condition.id === "review" && !active && state.workflows && (
                          <StageBriefPreview
                            item={item}
                            workflows={state.workflows}
                            agents={state.agents}
                            githubReadOnly={state.githubReadOnly}
                            conversational
                          />
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {!!metConditions.length && (
                <details>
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
          {findings.length > 0 && (
            <section
              aria-label={t.stints.reviewFindings}
              className="max-h-48 overflow-y-auto overscroll-contain"
            >
              {findings.map((finding) => (
                <article
                  key={finding.id}
                  aria-label={finding.title}
                  className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border py-2"
                >
                  <Badge
                    variant={
                      finding.severity === "blocker" || finding.severity === "major"
                        ? "danger"
                        : finding.severity === "minor"
                          ? "warning"
                          : "secondary"
                    }
                  >
                    {t.review.findings.severities[finding.severity]}
                  </Badge>
                  <strong className="min-w-0 break-words">{finding.title}</strong>
                  <code className="min-w-0 break-all">
                    {finding.path}:{finding.line}
                  </code>
                  <span className="ms-auto flex flex-wrap gap-2">
                    <Button
                      size="xs"
                      disabled={busy || !!active}
                      onClick={() => {
                        setFindingReason("");
                        setAcceptingFinding({ id: finding.id, title: finding.title });
                      }}
                    >
                      {t.review.findings.accept}
                    </Button>
                    {item.sendBackReason !== "no-implementation-stage" && (
                      <Button
                        size="xs"
                        disabled={busy || !!active}
                        aria-label={t.review.findings.sendBack(finding.title)}
                        onClick={() => void decideFinding("send-back", { ids: [finding.id] })}
                      >
                        {t.review.diff.sendBack}
                      </Button>
                    )}
                  </span>
                </article>
              ))}
            </section>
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
                              (multipleStints && group.proposals[0]?.stintId)) &&
                              group.proposals.map((entry) => (
                                <ProposalFile
                                  key={entry.stintId}
                                  proposal={entry}
                                  labels={labels}
                                  title={stintLabel(entry.stintId ?? "")}
                                />
                              ))}
                          </ProposalFile>
                          {changed.includes(proposal.path) && <strong>{labels.newProposal}</strong>}
                        </div>
                      </div>
                      {decisions[proposal.path] === "reject" && (
                        <div className="pl-6">
                          <p>{group.proposals.length > 1 ? labels.groupWarning : labels.warning}</p>
                          {isReview &&
                            (group.rejectionChangesContent ?? group.before !== group.after) && (
                              <p>{labels.reviewStaleAfterReject}</p>
                            )}
                        </div>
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
              {multiUnresolved ? (
                unresolvedItems.map((entry) => (
                  <div key={entry.stintId} className="space-y-2">
                    <span className="text-xs font-medium text-muted-foreground">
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
    </ComposerBanner.Root>
  );
  return active ? <ComposerBanner.Attachment>{banner}</ComposerBanner.Attachment> : banner;
}
