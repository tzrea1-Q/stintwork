// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { stageName } from "../../i18n/workflow-names";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Markdown } from "../../ui/Markdown";
import { unifiedLineDiff } from "@stintwork/core";
import { ReviewDiff } from "../../ReviewOverlay";
import type { WorkItemDiff } from "@stintwork/git";
import type { DrawerState } from "../useDrawerState";

type Proposal = {
  path: string;
  kind: "added" | "modified" | "deleted";
  hash: string;
  before: string | null;
  after: string | null;
};

function ProposalFile({
  proposal,
  labels,
}: {
  proposal: Proposal;
  labels: DrawerState["t"]["conversation"]["closeStage"];
}) {
  const [view, setView] = useState<"diff" | "preview">("diff");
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
    <details className="min-w-0">
      <summary className="cursor-pointer break-all underline">
        {proposal.path} · {labels[proposal.kind]}
      </summary>
      <div className="min-w-0 space-y-2 py-2">
        {proposal.path.toLowerCase().endsWith(".md") && (
          <div className="flex gap-2">
            <Button aria-pressed={view === "diff"} onClick={() => setView("diff")}>
              {labels.diff}
            </Button>
            <Button aria-pressed={view === "preview"} onClick={() => setView("preview")}>
              {labels.preview}
            </Button>
          </div>
        )}
        {view === "preview" ? (
          <Markdown>{proposal.after ?? proposal.before ?? ""}</Markdown>
        ) : (
          <ReviewDiff diff={diff} />
        )}
      </div>
    </details>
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
};
type Preview = {
  canClose?: boolean;
  proposals: Proposal[];
  blockers: string[];
  unresolved: string | null;
  progress?: Progress;
  cleanupReason?: string;
  recoveryCleanupReason?: string;
};

export function CloseStageCard({
  state,
  onJump,
  openRequest = false,
}: {
  state: DrawerState;
  openRequest?: boolean;
  onJump: (kind: "permission" | "question" | "reply" | "working") => void;
}) {
  const { item, workflow, t } = state;
  const labels = t.conversation.closeStage;
  const id = useId();
  const stageIndex = workflow.stages.findIndex((stage) => stage.id === item.stage);
  const next = stageIndex < 0 ? undefined : workflow.stages[stageIndex + 1];
  const title = labels.title(next ? stageName(workflow, next, t) : "");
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
  const [preview, setPreview] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<Record<string, "accept" | "reject">>({});
  const [confirmed, setConfirmed] = useState(false);
  const [changed, setChanged] = useState<string[]>([]);
  const [error, setError] = useState("");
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
      applied?.();
      setPreview((previous) => ({ ...data, progress: data.progress ?? previous?.progress }));
      if (data.progress) {
        setExpanded(true);
        setDecisions((previous) => ({ ...data.progress?.decisions, ...previous }));
        setConfirmed((previous) => previous || !!data.progress?.unresolvedConfirmed);
      }
      return data;
    },
    [url, labels.loadFailed],
  );
  useEffect(() => {
    if (!expanded || busy || complete || lastRefreshKey.current === refreshKey) return;
    const controller = new AbortController();
    void load(controller.signal, () => {
      lastRefreshKey.current = refreshKey;
    }).catch(() => {
      if (!controller.signal.aborted) setError(labels.loadFailed);
    });
    return () => controller.abort();
  }, [expanded, busy, complete, refreshKey, load, labels.loadFailed]);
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
  async function close(current = preview, confirmation = confirmed) {
    if (!current || busy) return;
    loadVersion.current++;
    closingRef.current = true;
    setClosing(true);
    setBusy(true);
    setError("");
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
          previewHashes: Object.fromEntries(
            current.proposals.map(({ path, hash }) => [path, hash]),
          ),
          unresolvedConfirmed: confirmation,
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
      await load().catch(() => {});
      if (result.code === "proposals-changed" && Array.isArray(result.proposals)) {
        const proposals = result.proposals as Proposal[];
        setChanged(
          proposals
            .filter(
              (proposal) =>
                !current.proposals.some(
                  (old) => old.path === proposal.path && old.hash === proposal.hash,
                ),
            )
            .map(({ path }) => path),
        );
        setPreview((old) =>
          old ? { ...old, proposals, progress: result.progress ?? old.progress } : old,
        );
        setError(labels.changed);
        return;
      }
      if (result.code === "unresolved-unconfirmed") {
        setPreview((old) =>
          old
            ? { ...old, unresolved: result.unresolved, progress: result.progress ?? old.progress }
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
  if (!expanded) {
    const stage = workflow.stages[stageIndex];
    const nextStep =
      item.activeStint?.handoff?.nextStep ??
      item.stints?.find((stint) => stint.stage === item.stage && stint.handoff)?.handoff?.nextStep;
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2 py-3 text-sm">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          aria-expanded="false"
          onClick={() => setExpanded(true)}
        >
          <span
            className="block truncate font-semibold"
            data-truncate
            title={[labels.ready(stage ? stageName(workflow, stage, t) : ""), nextStep]
              .filter(Boolean)
              .join(" · ")}
          >
            {labels.ready(stage ? stageName(workflow, stage, t) : "")}
            {nextStep && <span className="font-normal text-muted-foreground"> · {nextStep}</span>}
          </span>
        </button>
        <Button
          variant="primary"
          disabled={busy || state.githubReadOnly}
          onClick={() => {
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
          }}
        >
          {title}
        </Button>
      </div>
    );
  }
  if (!preview)
    return (
      <div className="py-3">
        <p role={error ? "alert" : "status"}>{error || labels.loading}</p>
        {error && (
          <Button
            onClick={() => {
              setError("");
              void load().catch(() => setError(labels.loadFailed));
            }}
          >
            {labels.retry}
          </Button>
        )}
      </div>
    );
  if (preview.recoveryCleanupReason)
    return (
      <section className="space-y-3 py-3 text-sm" aria-label={title}>
        <p role="alert">{labels.recoveryCleanupBlocked}</p>
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            {labels.recoveryDetails}
          </summary>
          <p className="whitespace-pre-wrap break-words">{preview.recoveryCleanupReason}</p>
        </details>
        {error && <p role="alert">{error}</p>}
        <Button
          variant="primary"
          disabled={busy || state.githubReadOnly}
          onClick={() => void retryRecovery()}
        >
          {labels.retryRecovery}
        </Button>
      </section>
    );
  const blockers = preview.blockers;
  const showConfirmationReason = !!preview.unresolved && !confirmed;
  const action = (
    <Button
      variant="primary"
      disabled={busy || blockers.length > 0 || state.githubReadOnly}
      onClick={() => {
        if (showConfirmationReason) setConfirmed(true);
        void close(preview, confirmed || showConfirmationReason);
      }}
    >
      {showConfirmationReason
        ? labels.confirmApprove
        : preview.progress?.steps.some(
              (step) =>
                step.status === "failed" &&
                !(preview.canClose && step.id === "handoff" && step.error === "finish-in-progress"),
            ) && !changed.length
          ? labels.retry
          : title}
    </Button>
  );
  const blockerLines = blockers.map((code) => {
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
      code === "agent-working"
        ? labels.working
        : code === "reply-queued"
          ? labels.queued
          : code === "permission-pending"
            ? labels.permission
            : code === "question-pending"
              ? labels.question
              : labels.blocked;
    return (
      <p key={code} className="text-muted-foreground">
        {text}{" "}
        {kind && (
          <button type="button" className="underline" onClick={() => onJump(kind)}>
            {labels.jump}
          </button>
        )}
      </p>
    );
  });
  const steps = preview.progress?.steps.map((step) =>
    preview.canClose && step.id === "handoff" && step.error === "finish-in-progress"
      ? { ...step, status: "done" as const, error: undefined }
      : step,
  );
  const errors = steps?.filter((step) => step.error) ?? [];
  return (
    <section className="space-y-3 py-3 text-sm" aria-label={title}>
      {preview.progress ? (
        <div
          data-close-progress
          className="sticky top-0 z-10 -mt-3 space-y-2 border-b border-border bg-card pb-2 pt-3"
        >
          <h3 className="font-semibold text-foreground">{title}</h3>
          <ol className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4" aria-live="polite">
            {steps?.map((step) => (
              <li key={step.id}>
                {step.status === "done" ? "✓" : step.status === "failed" ? "!" : "○"}{" "}
                {labels[step.id]} · {labels[step.status]}
              </li>
            ))}
          </ol>
          {errors.map((step) => (
            <p key={step.id} role="alert">
              {step.error === "cleanup-blocked" ? (
                <>
                  {labels.cleanupBlocked}
                  {preview.cleanupReason && (
                    <span className="block whitespace-pre-wrap break-words">
                      {preview.cleanupReason}
                    </span>
                  )}
                </>
              ) : step.error === "no-checkpoint" ? (
                labels.noCheckpoint
              ) : step.error === "proposals-changed" ? (
                labels.changed
              ) : step.id === "handoff" ? (
                labels.handoffFailed
              ) : step.id === "checkpoint" ? (
                labels.checkpointFailed
              ) : step.id === "memory" ? (
                labels.memoryFailed
              ) : (
                labels.approvalFailed
              )}
            </p>
          ))}
          {error && !errors.length && <p role="alert">{error}</p>}
          <div data-request-actions className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {action}
            <div className="min-w-0 flex-1">
              {blockerLines}
              {showConfirmationReason && (
                <p className="text-muted-foreground">{labels.confirmFirst}</p>
              )}
              {state.githubReadOnly && <p className="text-muted-foreground">{labels.readOnly}</p>}
              {busy && (
                <p role="status" className="text-muted-foreground">
                  {labels.closing}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <h3 className="font-semibold text-foreground">{title}</h3>
      )}
      <p>{labels.summary}</p>
      {preview.proposals.length > 0 && (
        <div>
          <h4 className="font-semibold text-foreground">{labels.proposals}</h4>
          <ul className="space-y-2 py-2">
            {preview.proposals.map((proposal, index) => (
              <li key={proposal.path} className="min-w-0">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id={`${id}-${index}`}
                    checked={decisions[proposal.path] !== "reject"}
                    disabled={busy}
                    onChange={(event) =>
                      setDecisions((old) => ({
                        ...old,
                        [proposal.path]: event.target.checked ? "accept" : "reject",
                      }))
                    }
                  />
                  <div className="min-w-0">
                    <label htmlFor={`${id}-${index}`} className="sr-only">
                      {proposal.path}
                    </label>
                    <ProposalFile proposal={proposal} labels={labels} />
                    {changed.includes(proposal.path) && <strong>{labels.newProposal}</strong>}
                  </div>
                </div>
                {decisions[proposal.path] === "reject" && <p className="pl-6">{labels.warning}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview.unresolved && (
        <div className="space-y-2">
          <h4 className="font-semibold text-foreground">{labels.confirmStep}</h4>
          <p className="whitespace-pre-wrap break-words">{preview.unresolved}</p>
        </div>
      )}
      {!preview.progress && (
        <>
          {blockerLines}
          {error && <p role="alert">{error}</p>}
          <div data-request-actions className="sticky bottom-0 border-t border-border bg-card py-2">
            {action}
          </div>
        </>
      )}
    </section>
  );
}
