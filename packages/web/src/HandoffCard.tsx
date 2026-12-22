// SPDX-License-Identifier: Apache-2.0

import type { StintSummary } from "@stintwork/core";
import { Copy } from "lucide-react";
import { Fragment, useId } from "react";
import { CheckpointWarnings } from "./CheckpointWarnings";
import { eventError, renderCoreText, useLanguage } from "./i18n/language";
import { shortHash } from "./short-id";
import { Button } from "./ui/Button";
import { CodeBlock } from "./ui/CodeBlock";
import { Markdown } from "./ui/Markdown";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";
import { SystemEvent } from "./work-item/timeline/SystemEvent";

export function missingEvidence(stint: StintSummary) {
  return { handoff: !stint.handoff, checkpoint: !stint.checkpointCommit };
}

export function HandoffCard({
  stint,
  compact = false,
  raw,
}: {
  stint: StintSummary;
  compact?: boolean;
  raw?: string;
}) {
  const { t } = useLanguage();
  const title = useId();
  const missing = missingEvidence(stint);
  const content = raw ? (
    <CodeBlock className="whitespace-pre-wrap [overflow-wrap:anywhere]">{raw}</CodeBlock>
  ) : stint.handoff ? (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 py-2">
      {[
        { heading: t.stints.whereIStopped, text: stint.handoff.stoppedAt },
        { heading: t.stints.unresolved, text: stint.handoff.unresolved },
        { heading: t.stints.suggestedNext, text: stint.handoff.nextStep },
      ].map(({ heading, text }) => (
        <Fragment key={heading}>
          <dt className="text-sm text-muted-foreground">{heading}</dt>
          <dd className="min-w-0">
            <Markdown>{text}</Markdown>
          </dd>
        </Fragment>
      ))}
    </dl>
  ) : null;
  const checkpoint = (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 text-sm">
      {!compact && <span className="text-muted-foreground">{t.conversation.checkpoint}</span>}{" "}
      {!missing.checkpoint && stint.checkpointCommit ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <code title={stint.checkpointCommit} className="font-mono">
            {compact ? stint.checkpointCommit : shortHash(stint.checkpointCommit)}
          </code>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t.review.diff.copyHash(t.stints.checkpointCommit)}
                  onClick={() =>
                    void navigator.clipboard.writeText(stint.checkpointCommit as string)
                  }
                >
                  <Copy aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.review.diff.copyHash(t.stints.checkpointCommit)}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </span>
      ) : (
        <span className="text-attention-foreground">{t.stints.noCheckpoint}</span>
      )}
    </div>
  );
  if (compact) {
    const original = stint.error ?? "";
    const error =
      stint.recovery?.state === "fallback" && stint.recovery.reason
        ? original.replace(`Could not resume stint: ${stint.recovery.reason}`, "").trimStart()
        : original;
    const failure = error.match(/^(Checkpoint failed|Cannot inspect stint commits): /m);
    const diagnostic = failure ? error.slice(0, failure.index).trimEnd() : error;
    const failed = failure?.[1] === "Checkpoint failed";
    const copy = t.conversation.event;
    return (
      <>
        {diagnostic && (
          <SystemEvent label={copy.stintError} warning>
            <p role="alert" className="whitespace-pre-wrap">
              {eventError(stint.errorMessage, diagnostic, t)}
            </p>
          </SystemEvent>
        )}
        {(content || stint.status !== "running") && (
          <SystemEvent
            label={
              stint.status === "running"
                ? t.conversation.collectingHandoff
                : missing.handoff
                  ? copy.handoffMissing
                  : t.stints.handoff
            }
            warning={stint.status !== "running" && missing.handoff}
          >
            {content}
            {stint.status !== "running" && missing.handoff && (
              <p className="whitespace-pre-wrap">
                {stint.handoffError
                  ? t.stints.noHandoffError(
                      eventError(stint.handoffErrorMessage, stint.handoffError, t),
                    )
                  : t.stints.noHandoff}
              </p>
            )}
          </SystemEvent>
        )}
        {stint.status !== "running" && (
          <SystemEvent
            label={
              failed
                ? copy.checkpointFailed
                : stint.checkpointCommit
                  ? copy.saved
                  : t.stints.noCheckpoint
            }
            context={stint.checkpointCommit ? shortHash(stint.checkpointCommit) : undefined}
            warning={missing.checkpoint || !!failure || !!stint.checkpointWarnings?.length}
          >
            {failure && (
              <p className="whitespace-pre-wrap">
                {error
                  .slice(failure.index)
                  .replace(/^Checkpoint failed:/m, copy.checkpointFailed)
                  .replace(/^Cannot inspect stint commits:/m, copy.inspectFailed)}
              </p>
            )}
            {stint.checkpointCommit && checkpoint}
            {stint.worktree?.path && (
              <p>
                <code>{stint.worktree.path}</code>
              </p>
            )}
            <CheckpointWarnings warnings={stint.checkpointWarnings} variant="inline" />
          </SystemEvent>
        )}
      </>
    );
  }
  return (
    <article
      className="handoff-card my-3 rounded-2xl border border-border bg-card p-4 [overflow-wrap:anywhere] [&_h4]:font-semibold [&>p]:mt-2"
      aria-labelledby={title}
    >
      <h4 id={title}>{t.stints.handoff}</h4>
      {content}
      <CheckpointWarnings warnings={stint.checkpointWarnings} />
      {missing.handoff && stint.status !== "running" && (
        <p className="text-sm text-attention-foreground">
          {stint.handoffError
            ? t.stints.noHandoffError(
                renderCoreText(stint.handoffErrorMessage, stint.handoffError, t),
              )
            : t.stints.noHandoff}
        </p>
      )}
      {stint.status !== "running" && checkpoint}
    </article>
  );
}
