// SPDX-License-Identifier: Apache-2.0
import { coreText, type StintSummary } from "@stintwork/core";
import { FileText, Info, RotateCcw } from "lucide-react";
import type { Catalog } from "./i18n/en";
import { eventError, renderCoreText, translateCoreText, useLanguage } from "./i18n/language";
import { Card, CardContent, CardHeader } from "./ui/Card";
import { Disclosure } from "./ui/Disclosure";
import { IconChip } from "./ui/IconChip";
import { PropertyList, PropertyRow } from "./ui/PropertyRow";
import { StatusChip } from "./ui/StatusChip";
import { SystemEvent } from "./work-item/timeline/SystemEvent";

export function recoveryStatus(stint: StintSummary, t: Catalog) {
  const state = stint.recovery?.state;
  return state && (stint.status === "running" || state === "resumed")
    ? t.stints.recovery.states[state]
    : null;
}

export function StintRecovery({
  stint,
  variant = "card",
}: {
  stint: StintSummary;
  variant?: "card" | "inline" | "history";
}) {
  const { t } = useLanguage();
  const recovery = stint.recovery;
  if (!recovery?.state) return null;
  const launch = recovery.launch;
  const path = stint.worktree?.path;
  const fallback = recovery.state === "fallback" && stint.status !== "running";
  const reason = recovery.reason ? eventError(undefined, recovery.reason, t) : "";
  const status = (
    <>
      {!fallback && recoveryStatus(stint, t) && (
        <StatusChip status={recovery.state === "resumed" ? "success" : "running"}>
          {recoveryStatus(stint, t)}
        </StatusChip>
      )}
    </>
  );
  const details = (
    <PropertyList className="mt-2 px-2 pb-2">
      {reason && (
        <PropertyRow
          icon={Info}
          label={t.stints.recovery.reason}
          value={<span className="whitespace-pre-wrap">{reason}</span>}
        />
      )}
      {variant !== "history" &&
        stint.error &&
        stint.error !== `Could not resume stint: ${recovery.reason}` && (
          <PropertyRow
            icon={Info}
            label={t.stints.recovery.diagnostic}
            value={
              <span className="whitespace-pre-wrap">
                {renderCoreText(stint.errorMessage, stint.error, t)}
              </span>
            }
          />
        )}
      {path && (
        <PropertyRow
          icon={FileText}
          label={t.stints.recovery.worktree}
          value={<code>{path}</code>}
        />
      )}
      {launch && (
        <>
          <PropertyRow
            icon={Info}
            label={t.stints.recovery.recordedSource}
            value={
              <span>
                {translateCoreText(coreText({ code: `agent.source.${launch.source}` }), t)}
              </span>
            }
          />
          <PropertyRow
            icon={Info}
            label={t.stints.recovery.selectionReason}
            value={
              <span>
                {translateCoreText(coreText({ code: `agent.reason.${launch.reason}` }), t)}
              </span>
            }
          />
          <PropertyRow
            icon={FileText}
            label={t.stints.preparation.executable}
            value={<code>{launch.executable.path}</code>}
          />
          <PropertyRow
            icon={Info}
            label={t.stints.preparation.version}
            value={<span>{launch.executable.version}</span>}
          />
          <PropertyRow
            icon={Info}
            label={t.stints.preparation.adapterVersion}
            value={<span>{launch.adapterVersion}</span>}
          />
          <PropertyRow
            icon={FileText}
            label={t.stints.recovery.adapter}
            value={<code>{launch.adapterEntry}</code>}
          />
        </>
      )}
    </PropertyList>
  );
  if (variant === "history")
    return (
      <SystemEvent
        className="stint-recovery"
        warning={fallback || !!reason}
        label={
          <span>
            {fallback
              ? t.conversation.event.resumeFailed
              : (recoveryStatus(stint, t) ?? t.conversation.event.resumeEnded)}
          </span>
        }
      >
        {details}
      </SystemEvent>
    );
  const content = (
    <>
      {fallback && (
        <p role="status" className="text-attention-foreground">
          {stint.checkpointCommit
            ? t.stints.recovery.saved(stint.checkpointCommit)
            : !stint.error?.includes("Checkpoint failed:")
              ? t.stints.recovery.unchanged
              : path
                ? t.stints.recovery.checkpointFailed(
                    path,
                    renderCoreText(stint.errorMessage, stint.error ?? reason, t),
                  )
                : t.stints.recovery.checkpointFailedUnknown(
                    renderCoreText(stint.errorMessage, stint.error ?? reason, t),
                  )}
        </p>
      )}
      <Disclosure label={t.stints.recovery.details}>{details}</Disclosure>
    </>
  );
  if (variant === "inline")
    return (
      <div className="my-3">
        {status}
        {content}
      </div>
    );
  return (
    <Card
      size="sm"
      className="stint-recovery my-3 min-w-0 overflow-visible [overflow-wrap:anywhere]"
    >
      <CardHeader className="flex min-w-0 flex-row flex-wrap items-center gap-3">
        <IconChip icon={RotateCcw} tone="attention" />
        <strong className="min-w-0">{t.review.visualRefresh07.recovery}</strong>
        {status}
      </CardHeader>
      <CardContent className="pt-0">{content}</CardContent>
    </Card>
  );
}
