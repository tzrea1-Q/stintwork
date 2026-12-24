// SPDX-License-Identifier: Apache-2.0

import {
  approvalReopenState,
  builtInWorkflows,
  evidenceStale,
  type MergeMethod,
  type ProjectSnapshot,
  type PullRequestPreview,
  stageAgent,
  type WorkflowDefinitions,
} from "@stintwork/core";
import { GitMerge } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { agentName } from "./agent-name";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "./i18n/language";
import { stageName } from "./i18n/workflow-names";
import { PullRequestChecksPanel } from "./PullRequestChecksPanel";
import { shortHash } from "./short-id";
import { AgentIcon } from "./ui/AgentIcon";
import { Button } from "./ui/Button";
import { CodeBlock } from "./ui/CodeBlock";
import { Dialog, DialogContent, DialogTitle } from "./ui/Dialog";
import { SplitButton } from "./ui/SplitButton";
import type { BoardWorkItem } from "./WorkItemCard";
import { ComposerBanner } from "./work-item/ComposerBanner";

export function ShipActions({
  item,
  agents = [],
  workflows = builtInWorkflows,
  mainBranch,
  mainHead,
  hasGithubRemote,
  visible = true,
  onPausePolling,
  pager,
}: {
  item: BoardWorkItem;
  agents?: ProjectSnapshot["agents"];
  workflows?: WorkflowDefinitions;
  mainBranch?: string;
  mainHead?: string;
  hasGithubRemote?: boolean;
  visible?: boolean;
  onPausePolling?: (paused: boolean) => void;
  pager?: ReactNode;
}) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [progressKey, setProgress] = useState<"publishing" | "merging" | "verifying" | "working">(
    "working",
  );
  const progress = t.review.ship[progressKey];
  const [error, setError] = useErrorText({ invalid: t.connection.errors.invalidResponse });
  const [paths, setPaths] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [conflictRefusal, setConflictRefusal] = useState(false);
  const conflictRefusalRef = useRef(false);
  const [result, setResult] = useState<
    { commit: string; pr?: number } | { stage: string; name: string; resolving?: boolean }
  >();
  const workflow = workflows[item.workflow];
  const sentBack =
    result && "stage" in result && workflow.stages.find((stage) => stage.id === result.stage);
  const message = !result
    ? ""
    : "commit" in result
      ? t.review.ship.shippedAt(result.pr, result.commit)
      : result.resolving
        ? t.review.ship.conflictStarted
        : t.review.ship.sentBack(sentBack ? stageName(workflow, sentBack, t) : result.name);
  const [preview, setPreview] = useState<PullRequestPreview | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeMethod, setMergeMethod] = useState<MergeMethod | null>(null);
  const [opened, setOpened] = useState<typeof item.pullRequest>();
  const publishingTrigger = useRef<HTMLButtonElement>(null);
  const mergeTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    onPausePolling?.(busy || previewOpen || mergeOpen);
    return () => onPausePolling?.(false);
  }, [busy, previewOpen, mergeOpen, onPausePolling]);
  const pullRequest = item.pullRequest ?? opened;
  const ci = item.pullRequestChecks;
  const stages = workflow.stages;
  const reviewStage = stages.find(({ gate }) => gate === "evidence");
  const approval = item.stages[reviewStage?.id ?? "review"]?.approved;
  const reviewed =
    approval &&
    approvalReopenState(item.stages, stages, reviewStage?.id ?? "review") === "current" &&
    typeof approval === "object" &&
    "commit" in approval &&
    typeof approval.commit === "string"
      ? approval.commit
      : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the conflict report when either observed commit changes.
  useEffect(() => {
    setConflicts([]);
    if (conflictRefusalRef.current) setError("");
    conflictRefusalRef.current = false;
    setConflictRefusal(false);
  }, [reviewed, mainHead, setError]);
  // The conflict section replaces the button that was pressed; keep keyboard focus on its successor.
  useEffect(() => {
    if (conflicts.length > 0 && document.activeElement === document.body)
      publishingTrigger.current?.focus({ preventScroll: true });
  }, [conflicts]);
  const fixStage =
    stages.find((stage) => stage.gate === "evidence") ??
    [...stages].reverse().find((stage) => stage.skill);
  const agent =
    item.conflictResolutionAgent ??
    (fixStage ? stageAgent(item, fixStage.id, agents, workflows) : "");
  const name = agentName(agent, agents);
  const destination = pullRequest?.base ?? (mainBranch === "HEAD" ? undefined : mainBranch);
  const mergeReady =
    !!reviewed &&
    !!pullRequest &&
    !!ci &&
    ci.number === pullRequest.number &&
    ci.headCommit === pullRequest.headCommit &&
    (ci.state === "OPEN" || ci.state === "MERGED") &&
    ci.checks.length > 0 &&
    ci.checks.every((check) => check.bucket === "pass") &&
    !evidenceStale(item, ci.headCommit);
  if (stages.find(({ id }) => id === item.stage)?.gate !== "merge" && !item.merged) return null;
  const blockers = [
    ...(item.activeStint || item.stints.some(({ status }) => status === "running")
      ? [t.review.ship.running]
      : []),
    ...(item.memoryProposals?.length ? [t.review.ship.memory] : []),
    ...(item.checkExecution?.endedAt === null ? [t.review.ship.checks] : []),
    ...(item.reviewEvidenceError
      ? [
          item.reviewEvidenceError.replace(
            /^Cannot read Review evidence: /,
            `${t.coreText["ship.evidenceUnreadable"]} `,
          ),
        ]
      : []),
  ];
  async function action(
    name:
      | "merge-local"
      | "send-back"
      | "resolve-conflicts"
      | "preview-pr"
      | "open-pr"
      | "preview-merge-pr"
      | "merge-pr",
  ) {
    setBusy(true);
    setProgress(
      name === "open-pr"
        ? "publishing"
        : name === "merge-pr"
          ? "merging"
          : name === "merge-local" || name === "send-back"
            ? "working"
            : "verifying",
    );
    setError("");
    setConflictRefusal(false);
    conflictRefusalRef.current = false;
    setPaths([]);
    if (name !== "resolve-conflicts") setConflicts([]);
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/ship/${name}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            name === "open-pr"
              ? { confirmation: preview?.confirmation }
              : name === "merge-pr"
                ? { mergeMethod }
                : {},
          ),
        },
      );
      const result = await readResponseJson(response);
      if (!response.ok) {
        conflictRefusalRef.current = result.reasonMessage?.code === "ship.conflicts";
        setConflictRefusal(conflictRefusalRef.current);
        setConflicts(result.conflicts ?? []);
        setPaths(result.paths ?? []);
        throw new CoreTextError(result, t.review.ship.error);
      }
      if (name === "preview-pr") {
        setPreview(result.preview);
        setPreviewOpen(true);
        return;
      }
      if (name === "preview-merge-pr") {
        if (!Object.hasOwn(t.review.ship.methods, result.mergeMethod)) {
          setError({ key: "invalid" });
          return;
        }
        setMergeMethod(result.mergeMethod);
        setMergeOpen(true);
        return;
      }
      if (name === "open-pr") {
        setOpened(result.pullRequest);
        setPreviewOpen(false);
        return;
      }
      if (
        name !== "send-back" &&
        name !== "resolve-conflicts" &&
        (typeof result.merged?.commit !== "string" || !result.merged.commit.trim())
      ) {
        setMergeOpen(false);
        setError({ key: "invalid" });
        return;
      }
      setResult(
        name === "send-back" || name === "resolve-conflicts"
          ? {
              stage: result.stage,
              name: result.stageName,
              ...(name === "resolve-conflicts" ? { resolving: true } : {}),
            }
          : {
              commit: result.merged.commit,
              pr: name === "merge-pr" ? pullRequest?.number : undefined,
            },
      );
      setMergeOpen(false);
    } catch (cause) {
      if (name === "open-pr") setPreviewOpen(false);
      if (name === "merge-pr") setMergeOpen(false);
      setError(cause instanceof Error ? cause : t.review.ship.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ComposerBanner.Root
      detached
      density="spacious"
      role="region"
      aria-label={t.review.ship.label}
      className="handoff-card my-2 [overflow-wrap:anywhere] [&_h4]:font-semibold [&_dt]:font-semibold [&_dl>div]:mt-2"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          <GitMerge />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-1">
          <h3 className="text-base font-semibold">
            {item.merged ? t.review.ship.shipped : t.review.ship.ship}
          </h3>
          {!item.merged && (
            <span>
              {t.review.findings.reviewedCommit}
              <code title={reviewed || undefined}>
                {reviewed ? shortHash(reviewed) : t.conversation.event.unavailable}
              </code>{" "}
              · {t.review.ship.destination}{" "}
              <code>
                {pullRequest && `${pullRequest.repo} / `}
                {destination || t.conversation.event.unavailable}
              </code>
            </span>
          )}
          {pullRequest && (
            <span>
              <a className="underline" href={pullRequest.url} target="_blank" rel="noreferrer">
                {t.review.ship.view}
              </a>{" "}
              <code>{pullRequest.branch}</code>
            </span>
          )}
        </ComposerBanner.Content>
        <ComposerBanner.Actions data-request-actions>
          {pager}
          {!item.merged &&
            !(conflicts.length > 0 && !pullRequest) &&
            (pullRequest ? (
              <Button
                ref={mergeTrigger}
                size="sm"
                variant="primary"
                disabled={busy || blockers.length > 0 || !!message || !mergeReady}
                onClick={() => void action("preview-merge-pr")}
              >
                {busy ? progress : t.review.ship.mergePr}
              </Button>
            ) : hasGithubRemote === false ? (
              <Button
                variant="primary"
                size="sm"
                disabled={busy || blockers.length > 0 || !!message}
                onClick={() => void action("merge-local")}
              >
                {busy ? progress : t.review.ship.local}
              </Button>
            ) : (
              <SplitButton
                ref={publishingTrigger}
                label={busy ? progress : t.review.ship.openPr}
                menuLabel={t.review.ship.moreWays}
                disabled={blockers.length > 0 || !!message}
                busy={busy}
                onClick={() => void action("preview-pr")}
                items={[
                  {
                    label: t.review.ship.localOnly,
                    description: t.review.ship.localExplanation,
                    onClick: () => void action("merge-local"),
                  },
                ]}
              />
            ))}
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      <div className="min-w-0 ps-8 space-y-2">
        {item.merged ? (
          <p>
            {t.review.ship.mergedAt}
            <time dateTime={item.merged.at}>{item.merged.at}</time> ·{" "}
            <code title={item.merged.commit}>{shortHash(item.merged.commit)}</code>
            {item.merged.pr && (
              <>
                {" "}
                · {t.review.ship.pullRequest(item.merged.pr)}
                {item.merged.method && <> ({t.review.ship.methods[item.merged.method]})</>}
              </>
            )}
          </p>
        ) : (
          <>
            {!pullRequest && (
              <p>
                {hasGithubRemote === false
                  ? t.review.ship.localExplanation
                  : t.review.ship.publishExplanation}
              </p>
            )}
            {blockers.length > 0 && (
              <ul aria-label={t.review.ship.refusals}>
                {blockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
            {pullRequest ? (
              <>
                <p>{mergeReady ? t.review.ship.rechecks : t.review.ship.notReady}</p>
                {visible && (
                  <PullRequestChecksPanel
                    item={{ ...item, pullRequest }}
                    paused={busy || mergeOpen || !!message}
                  />
                )}
                {mergeMethod && (
                  <Dialog
                    open={visible && mergeOpen}
                    onOpenChange={(open) => {
                      if (!open && !busy) setMergeOpen(false);
                    }}
                  >
                    <DialogContent
                      onExitComplete={() => setMergeMethod(null)}
                      returnFocusRef={mergeTrigger}
                      aria-describedby={undefined}
                      className="[overflow-wrap:anywhere] [&_p]:my-3"
                      onEscapeKeyDown={(event) => {
                        if (busy) event.preventDefault();
                      }}
                      onPointerDownOutside={(event) => {
                        if (busy) event.preventDefault();
                      }}
                    >
                      {busy && <p role="status">{progress}</p>}
                      <DialogTitle className="text-lg font-medium">
                        {t.review.ship.confirmMerge}
                      </DialogTitle>
                      <p>
                        {t.review.findings.reviewedCommit}
                        <code>{reviewed}</code>
                      </p>
                      <p>
                        {t.review.ship.pullRequest(pullRequest.number)} →{" "}
                        <code>{pullRequest.base}</code> · {t.review.ship.mergeMethod}{" "}
                        <strong>{t.review.ship.methods[mergeMethod]}</strong>
                      </p>
                      <div className="flex justify-end gap-2">
                        <Button type="button" disabled={busy} onClick={() => setMergeOpen(false)}>
                          {t.review.ship.cancel}
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          className="h-auto min-h-8 whitespace-normal py-1"
                          disabled={busy || blockers.length > 0 || !!message || !mergeReady}
                          onClick={() => void action("merge-pr")}
                        >
                          {t.review.ship.confirmMethod(mergeMethod)}
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}
              </>
            ) : null}
            {preview && (
              <Dialog
                open={visible && previewOpen}
                onOpenChange={(open) => {
                  if (!open && !busy) setPreviewOpen(false);
                }}
              >
                <DialogContent
                  onExitComplete={() => setPreview(null)}
                  returnFocusRef={publishingTrigger}
                  aria-label={t.review.ship.confirmPublishing}
                  aria-describedby={undefined}
                  className="[overflow-wrap:anywhere] [&_p]:my-3"
                  onEscapeKeyDown={(event) => {
                    if (busy) event.preventDefault();
                  }}
                  onPointerDownOutside={(event) => {
                    if (busy) event.preventDefault();
                  }}
                >
                  {busy && <p role="status">{progress}</p>}
                  <DialogTitle className="text-lg font-medium">
                    {t.review.ship.confirmPublishing}
                  </DialogTitle>
                  {!preview.existingPrUrl && (
                    <>
                      <p>{t.review.ship.confirmPushTitle}</p>
                      <p>{t.review.ship.pushWarning}</p>
                    </>
                  )}
                  {reviewed && (
                    <p>
                      {t.review.findings.reviewedCommit}
                      <code>{reviewed}</code>
                    </p>
                  )}
                  <p>
                    {t.review.ship.remote}
                    <code>{preview.remote}</code> · <code>{preview.remoteUrl}</code>
                  </p>
                  <p>
                    {t.review.ship.branch}
                    <code>{preview.branch}</code> → <code>{preview.base}</code>
                  </p>
                  <p>
                    {t.review.ship.commit}
                    <code>{preview.headCommit}</code>
                  </p>
                  <p>
                    {t.review.ship.title}
                    {preview.title}
                  </p>
                  <CodeBlock className="max-h-60">{preview.body}</CodeBlock>
                  {preview.existingPrUrl && (
                    <>
                      <p>
                        <a href={preview.existingPrUrl}>{preview.existingPrUrl}</a>
                      </p>
                      <p>{t.review.ship.adoptionNotice(preview.parentNumber)}</p>
                    </>
                  )}
                  {preview.parentWillNotClose && (
                    <p role="alert">{t.review.ship.parentWillNotClose}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button type="button" disabled={busy} onClick={() => setPreviewOpen(false)}>
                      {t.review.ship.cancel}
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      className="h-auto min-h-8 whitespace-normal py-1"
                      disabled={busy || blockers.length > 0 || !!pullRequest}
                      onClick={() => void action("open-pr")}
                    >
                      {preview.existingPrUrl
                        ? t.review.ship.confirmAdoption
                        : t.review.ship.confirmPush}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            )}
            {conflicts.length > 0 && (
              <section aria-label={t.review.ship.conflicts}>
                <h4>{t.review.ship.conflicts}</h4>
                <p>
                  {t.review.ship.conflictExplanation(
                    destination ?? t.conversation.event.unavailable,
                  )}
                </p>
                <ul className="max-h-40 overflow-y-auto">
                  {conflicts.map((path) => (
                    <li key={path}>
                      <code>{path}</code>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || !!message}
                    onClick={() => void action("send-back")}
                  >
                    {t.review.ship.sendBack}
                  </Button>
                  {!pullRequest && (
                    <Button
                      ref={publishingTrigger}
                      type="button"
                      variant="primary"
                      disabled={busy || !!message}
                      onClick={() => void action("resolve-conflicts")}
                    >
                      <AgentIcon agent={agent} name={name} />
                      {t.review.ship.resolveConflicts(name)}
                    </Button>
                  )}
                </div>
              </section>
            )}
          </>
        )}
        {paths.length > 0 && (
          <ul aria-label={t.review.ship.paths}>
            {paths.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        )}
        {error && !(conflicts.length > 0 && conflictRefusal) && (
          <p role="alert" className="warning text-attention-foreground">
            {error}
          </p>
        )}
        {busy && <p role="status">{progress}</p>}
        {message && <p role="status">{message}</p>}
      </div>
    </ComposerBanner.Root>
  );
}
