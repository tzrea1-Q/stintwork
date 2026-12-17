// SPDX-License-Identifier: Apache-2.0

import type { StintSummary } from "@stintwork/core";
import { Copy } from "lucide-react";
import { Fragment, useId } from "react";
import { CheckpointWarnings } from "./CheckpointWarnings";
import { renderCoreText, useLanguage } from "./i18n/language";
import { AnimatedDisclosure } from "./work-item/timeline/AnimatedDisclosure";
import { CodeBlock } from "./ui/CodeBlock";
import { Markdown } from "./ui/Markdown";
import { shortHash } from "./short-id";
import { Button } from "./ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";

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
  return (
    <article
      className={`handoff-card my-3 rounded-2xl border border-border bg-card [overflow-wrap:anywhere] [&_h4]:font-semibold [&>p]:mt-2 ${compact ? "p-3 [&_dd_p]:my-1" : "p-4"}`}
      aria-labelledby={title}
    >
      <h4 id={title} className={compact && content ? "sr-only" : undefined}>
        {t.stints.handoff}
      </h4>
      {compact && content ? (
        <AnimatedDisclosure label={t.stints.handoff}>{content}</AnimatedDisclosure>
      ) : (
        content
      )}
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
      {stint.status !== "running" && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 text-sm">
          <span className="text-muted-foreground">{t.conversation.checkpoint}</span>{" "}
          {!missing.checkpoint && stint.checkpointCommit ? (
            <span className="inline-flex items-center gap-1">
              <code title={stint.checkpointCommit} className="font-mono">
                {shortHash(stint.checkpointCommit)}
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
                  <TooltipContent>
                    {t.review.diff.copyHash(t.stints.checkpointCommit)}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </span>
          ) : (
            <span className="text-attention-foreground">{t.stints.noCheckpoint}</span>
          )}
        </div>
      )}
    </article>
  );
}
