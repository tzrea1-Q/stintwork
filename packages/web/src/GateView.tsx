// SPDX-License-Identifier: Apache-2.0

import {
  approvalReopenState,
  builtInWorkflows,
  deriveAttentionItems,
  gateReadiness,
  type StageId,
  stageUnresolvedHandoff,
  type Warning,
  type WorkflowDefinitions,
} from "@stintwork/core";
import { CheckCircle2, Circle, GitCommitHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { refreshGithubItem } from "./github-refresh";
import { HandoffAnswer } from "./HandoffAnswer";
import { HandoffCard } from "./HandoffCard";
import {
  CoreTextError,
  readResponseJson,
  translateCoreText,
  useErrorText,
  useLanguage,
} from "./i18n/language";
import { stageName } from "./i18n/workflow-names";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from "./ui/AlertDialog";
import { Button } from "./ui/Button";
import { Checkbox } from "./ui/Checkbox";
import { Markdown } from "./ui/Markdown";
import { PropertyList, PropertyRow } from "./ui/PropertyRow";
import { SegmentedProgress } from "./ui/SegmentedProgress";
import { StatusChip } from "./ui/StatusChip";
import type { BoardWorkItem } from "./WorkItemCard";

export function useGateAction(
  item: BoardWorkItem,
  workflows: WorkflowDefinitions,
  notify = true,
  onSuccess?: () => void,
) {
  const { t } = useLanguage();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useErrorText();
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const confirmationCheckboxId = useId();
  const [confirmation, setConfirmation] = useState<{ stage: StageId; text: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const github = item.github;
  const stages = workflows[item.workflow].stages;
  const current = stages.find(({ id }) => id === item.stage);
  async function act(stage: StageId, action: "approve" | "reopen", confirmed = false) {
    const unresolved = action === "approve" ? stageUnresolvedHandoff(item, stage) : undefined;
    if (unresolved && !confirmed) {
      setChecked(false);
      setConfirmation({ stage, text: unresolved });
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(
        github
          ? `/api/github/items/${github.number}/gates/${action}`
          : `/api/work-items/${encodeURIComponent(item.slug)}/gates/${encodeURIComponent(stage)}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            github
              ? {
                  stage,
                  ...(confirmed ? { confirmUnresolved: true } : {}),
                  reviewedDigest:
                    action === "reopen"
                      ? (github.reviewDigest ?? github.reopenDigest)
                      : github.reviewDigest,
                  reviewedHead: github.reviewHead,
                }
              : confirmed
                ? { confirmUnresolved: true }
                : {},
          ),
        },
      );
      const result = await readResponseJson(response);
      if (!response.ok) {
        if (
          result.reasonCode === "unresolved-confirmation-required" &&
          typeof result.unresolved === "string"
        ) {
          setChecked(false);
          setConfirmation({ stage, text: result.unresolved });
          return;
        }
        if (
          github &&
          ["detail-unavailable", "evidence-changed", "head-changed"].includes(result.code)
        )
          setRefreshNeeded(true);
        throw new CoreTextError(result, t.stints.changeGateFailed);
      }
      if (notify) toast.success(t.actionToast.gateChanged);
      onSuccess?.();
      if (github) {
        setMessage(
          t.stints.githubApproval[result.approval as "current" | "stale" | "unknown"] ??
            t.stints.githubApproval.unknown,
        );
        setRefreshNeeded(true);
        return;
      }
      const next = stages.find(({ id }) => id === result.stage);
      const name = next ? stageName(workflows[item.workflow], next, t) : result.stage;
      setMessage(
        action === "approve"
          ? result.approval === "stale"
            ? t.stints.localApprovalStaleAfterApprove(
                current ? stageName(workflows[item.workflow], current, t) : stage,
              )
            : t.stints.gateApproved(name)
          : t.stints.gateReopened(name),
      );
    } catch (cause) {
      if (notify) toast.error(t.actionToast.failed);
      setError(cause instanceof Error ? cause : t.stints.changeGateFailed);
    } finally {
      setSaving(false);
    }
  }

  return {
    saving,
    setSaving,
    message,
    setMessage,
    error,
    setError,
    refreshNeeded,
    setRefreshNeeded,
    act,
    confirmationDialog: (
      <AlertDialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmation(null);
            setChecked(false);
          }
        }}
      >
        <AlertDialogContent aria-describedby={undefined}>
          <AlertDialogTitle className="mb-3 text-lg font-medium">
            {t.stints.confirmUnresolvedTitle}
          </AlertDialogTitle>
          {confirmation && <Markdown>{confirmation.text}</Markdown>}
          <label htmlFor={confirmationCheckboxId} className="my-4 flex items-center gap-2">
            <Checkbox
              id={confirmationCheckboxId}
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
            />
            {t.stints.confirmUnresolved}
          </label>
          <div className="flex gap-2">
            <AlertDialogCancel asChild>
              <Button>{t.stints.cancel}</Button>
            </AlertDialogCancel>
            <Button
              variant="primary"
              disabled={!checked || saving}
              onClick={() => {
                if (confirmation) {
                  const stage = confirmation.stage;
                  setConfirmation(null);
                  setChecked(false);
                  void act(stage, "approve", true);
                }
              }}
            >
              {t.stints.approve(current ? stageName(workflows[item.workflow], current, t) : "")}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}

export function GateView({
  item,
  warnings = [],
  workflows = builtInWorkflows,
  githubReadOnly = false,
  showHandoffAnswer = true,
  hideApprove = false,
  details = true,
  action,
}: {
  item: BoardWorkItem;
  githubReadOnly?: boolean;
  showHandoffAnswer?: boolean;
  hideApprove?: boolean;
  details?: boolean;
  action?: ReturnType<typeof useGateAction>;
  warnings?: Warning[];
  workflows?: WorkflowDefinitions;
}) {
  const { t } = useLanguage();
  const [showMet, setShowMet] = useState(false);
  const localAction = useGateAction(item, workflows);
  const {
    saving,
    setSaving,
    message,
    setMessage,
    error,
    setError,
    refreshNeeded,
    setRefreshNeeded,
    act,
  } = action ?? localAction;
  const github = item.github;
  const reviewAvailable = !!github?.reviewDigest && !!github.reviewHead;
  const reopenAvailable = !!(github?.reviewDigest || github?.reopenDigest) && !!github?.reviewHead;
  const gate = gateReadiness(item, workflows);
  const disabledReason =
    gate.reason?.code === "gate.running" ||
    gate.reason?.code === "gate.activeWrite" ||
    !gate.conditions.some((condition) => !condition.ready)
      ? translateCoreText(gate.reason, t)
      : t.stints.gateBlockedBy(
          gate.conditions
            .filter((condition) => !condition.ready)
            .map((condition) => translateCoreText(condition.label, t))
            .join(", "),
        );
  const emptyGithubSpec =
    !!github &&
    item.spec === null &&
    gate.conditions.some((condition) => condition.action.code === "gate.githubSpecRequired");
  const stages = workflows[item.workflow].stages;
  const position = stages.findIndex(({ id }) => id === item.stage);
  const current = stages[position];
  if (!current) return null;
  warnings = warnings.filter(
    ({ path, message }) =>
      path.startsWith(`.scratch/${item.slug}/`) ||
      item.outputWarnings?.some((warning) => warning.path === path && warning.message === message),
  );
  const checkpoint = item.stints.find(({ checkpointCommit }) => checkpointCommit)?.checkpointCommit;
  const lastHandoff = item.stints.find(({ handoff }) => handoff);
  const unresolved = deriveAttentionItems({ workItems: [item], workflows }).find(
    (entry) => entry.kind === "handoff-unresolved" && entry.stintId === lastHandoff?.id,
  );
  const earlier = stages
    .slice(0, position)
    .filter(
      ({ id }) =>
        item.stages[id]?.approved && approvalReopenState(item.stages, stages, id) === "current",
    );

  return (
    <section
      aria-label={t.stints.gate(stageName(workflows[item.workflow], current, t))}
      className="handoff-card my-3 rounded-2xl border border-border bg-card p-4 [overflow-wrap:anywhere] [&_h4]:font-semibold [&>h4]:mt-2 [&>p]:mt-2"
    >
      <h3 className="drawer-section-heading mb-3 flex items-center gap-2 text-base font-semibold">
        {t.stints.gate(stageName(workflows[item.workflow], current, t))}
      </h3>
      {gate.conditions.length > 0 && (
        <div className="my-3 space-y-3">
          <p>
            {t.needsYou.conditionsMet(
              gate.conditions.filter((condition) => condition.ready).length,
              gate.conditions.length,
            )}
          </p>
          <SegmentedProgress
            value={gate.conditions.filter((condition) => condition.ready).length}
            total={gate.conditions.length}
            label={t.stints.gateConditions(stageName(workflows[item.workflow], current, t))}
          />
          {details && (
            <ul
              aria-label={t.stints.gateConditions(stageName(workflows[item.workflow], current, t))}
              className="space-y-2"
            >
              {(current.gate === "evidence"
                ? [
                    ...gate.conditions.filter((condition) => !condition.ready),
                    ...gate.conditions.filter((condition) => condition.ready),
                  ]
                : gate.conditions
              ).map((condition) => (
                <li
                  key={condition.id}
                  hidden={current.gate === "evidence" && condition.ready && !showMet}
                  className="rounded-xl border border-border p-3"
                >
                  <div className="flex items-start gap-2">
                    {condition.ready ? (
                      <CheckCircle2
                        aria-hidden="true"
                        className="size-4 shrink-0 text-success-foreground"
                      />
                    ) : (
                      <Circle
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    )}
                    <strong className="min-w-0 flex-1">
                      {translateCoreText(condition.label, t)}
                    </strong>
                    <span className="shrink-0">
                      <StatusChip status={condition.ready ? "success" : "attention"}>
                        {condition.ready ? t.stints.ready : t.stints.blocked}
                      </StatusChip>
                    </span>
                  </div>
                  {!condition.ready && current.gate !== "evidence" && (
                    <p>{translateCoreText(condition.action, t)}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {details &&
            current.gate === "evidence" &&
            gate.conditions.some((condition) => condition.ready) && (
              <button
                type="button"
                className="text-muted-foreground underline"
                aria-expanded={showMet}
                onClick={() => setShowMet(!showMet)}
              >
                {t.conversation.closeStage.metConditions(
                  gate.conditions.filter((condition) => condition.ready).length,
                )}
              </button>
            )}
        </div>
      )}
      {details && (
        <>
          {!checkpoint && !lastHandoff && !warnings.length ? (
            <p className="text-muted-foreground">{t.stints.emptyGateEvidence}</p>
          ) : (
            <>
              <PropertyList>
                <PropertyRow
                  icon={GitCommitHorizontal}
                  label={t.stints.lastCheckpoint}
                  value={
                    checkpoint ? (
                      <code className="block max-w-full overflow-auto font-mono">{checkpoint}</code>
                    ) : (
                      t.stints.noneRecorded
                    )
                  }
                />
              </PropertyList>
              {(lastHandoff || !item.activeStint) && (
                <>
                  <h4>{t.stints.lastHandoff}</h4>
                  {lastHandoff ? (
                    <HandoffCard stint={lastHandoff} />
                  ) : (
                    <p>{t.stints.noHandoffRecorded}</p>
                  )}
                </>
              )}
              {showHandoffAnswer && unresolved?.kind === "handoff-unresolved" && (
                <HandoffAnswer
                  key={unresolved.stintId}
                  item={unresolved}
                  onError={setError}
                  showDetails={false}
                />
              )}
              <h4>{t.stints.openWarnings}</h4>
              {warnings.length ? (
                <ul>
                  {warnings.map(({ path, message }) => (
                    <li key={`${path}:${message}`}>
                      <code>{path}</code> {message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{t.stints.noWarnings}</p>
              )}
            </>
          )}
          {emptyGithubSpec && github && (
            <p>
              <a href={github.url} target="_blank" rel="noreferrer">
                {t.stints.githubOpenIssue}
              </a>
            </p>
          )}
          {github && !reviewAvailable && <p>{t.stints.githubDetailRequired}</p>}
          {github &&
            stages
              .filter(
                ({ id }) =>
                  item.stages[id]?.approved &&
                  approvalReopenState(item.stages, stages, id) === "current",
              )
              .map((stage) => {
                const approval = item.stages[stage.id]?.approved;
                const state =
                  approval && typeof approval === "object" && "remoteState" in approval
                    ? approval.remoteState
                    : "unknown";
                return (
                  <p key={stage.id}>
                    {stageName(workflows[item.workflow], stage, t)}:{" "}
                    {
                      t.stints.githubApproval[
                        state === "current" || state === "stale" ? state : "unknown"
                      ]
                    }
                  </p>
                );
              })}
          {!github &&
            earlier.map((stage) => {
              const approval = item.stages[stage.id]?.approved;
              return approval &&
                typeof approval === "object" &&
                "state" in approval &&
                approval.state === "stale" &&
                "stateReason" in approval &&
                approval.stateReason === "head-changed" ? (
                <p key={stage.id}>
                  {stageName(workflows[item.workflow], stage, t)}:{" "}
                  {t.stints.localApprovalStale(stageName(workflows[item.workflow], stage, t))}
                </p>
              ) : null;
            })}
          {githubReadOnly && <p>{t.board.githubStatus.readOnly}</p>}
        </>
      )}
      {gate.nextStage && !hideApprove && (
        <>
          <Button
            type="button"
            variant="secondary"
            aria-describedby={!gate.ready ? "gate-approve-reason" : undefined}
            aria-busy={saving}
            disabled={
              githubReadOnly ||
              !gate.ready ||
              saving ||
              !!message ||
              refreshNeeded ||
              (!!github && !reviewAvailable)
            }
            onClick={() => void act(current.id, "approve")}
          >
            {t.stints.approve(stageName(workflows[item.workflow], current, t))}
            {saving && <span aria-hidden="true"> · {t.stints.approving}</span>}
          </Button>
          {!gate.ready && (
            <span id="gate-approve-reason" role="status" className="ml-2 text-muted-foreground">
              {disabledReason}
            </span>
          )}
        </>
      )}
      {hideApprove && !gate.ready && gate.nextStage && (
        <div>
          <Button disabled aria-describedby="gate-approve-reason">
            {t.stints.approve(stageName(workflows[item.workflow], current, t))}
          </Button>
          <span id="gate-approve-reason" role="status" className="ml-2 text-muted-foreground">
            {disabledReason}
          </span>
        </div>
      )}
      {earlier.map((stage) => (
        <Button
          key={stage.id}
          type="button"
          disabled={
            githubReadOnly ||
            saving ||
            !!message ||
            !!item.activeStint ||
            (!!github && (!reopenAvailable || refreshNeeded))
          }
          onClick={() => void act(stage.id, "reopen")}
        >
          {t.stints.reopen(stageName(workflows[item.workflow], stage, t))}
        </Button>
      ))}
      {github && (refreshNeeded || !reviewAvailable || emptyGithubSpec) && (
        <Button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await refreshGithubItem(github.number, t.stints.changeGateFailed);
              setRefreshNeeded(false);
              setMessage("");
              setError("");
            } catch (cause) {
              setError(cause instanceof Error ? cause : t.stints.changeGateFailed);
            } finally {
              setSaving(false);
            }
          }}
        >
          {t.stints.githubRefresh}
        </Button>
      )}
      {!action && localAction.confirmationDialog}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="warning text-attention-foreground">
          {error}
        </p>
      )}
    </section>
  );
}
