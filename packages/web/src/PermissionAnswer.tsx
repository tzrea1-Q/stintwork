// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelinePendingApprovalRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ApprovalText.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingApprovalActions.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { AgentProfile, StintEvent } from "@stintwork/core";
import { useRef, useState } from "react";
import { Shield } from "lucide-react";
import { toast } from "sonner";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "./i18n/language";
import { PermissionDetails } from "./PermissionDetails";
import { Button, InlineButton } from "./ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/Tooltip";
import { Dialog, DialogContent, DialogTitle } from "./ui/Dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/DropdownMenu";

type PermissionAnswerProps = {
  composer?: boolean;
  timeline?: boolean;
  showContext?: boolean;
  inline?: boolean;
  notify?: boolean;
  stintId: string;
  request: Pick<
    Extract<StintEvent, { type: "permission_request" }>,
    "requestId" | "options" | "details" | "attemptId" | "binding"
  > & { answering?: boolean };
  profile?: AgentProfile;
  onError?: (reason: string | Error) => void;
  onSuccess?: () => void;
};

export function PermissionAnswer(props: PermissionAnswerProps) {
  return (
    <PermissionAnswerBinding
      key={JSON.stringify([
        props.stintId,
        props.request.requestId,
        props.request.attemptId,
        props.request.binding,
      ])}
      {...props}
    />
  );
}

function PermissionAnswerBinding({
  stintId,
  request,
  profile,
  onError,
  onSuccess,
  composer = false,
  timeline = false,
  showContext = true,
  inline = false,
  notify = showContext,
}: PermissionAnswerProps) {
  const { t } = useLanguage();
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [error, setError] = useErrorText();

  async function answer(optionId: string) {
    if (request.binding === "reconnecting" || request.answering || sending || submitted) return;
    setSending(true);
    setError("");
    onError?.("");
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stintId)}/permissions/${encodeURIComponent(request.requestId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            optionId,
            ...(request.attemptId ? { attemptId: request.attemptId } : {}),
          }),
        },
      );
      if (!response.ok) {
        const body = await readResponseJson(response);
        throw new CoreTextError(body, t.needsYou.permissionFailed);
      }
      setSubmitted(optionId);
      onSuccess?.();
      if (notify) toast.success(t.actionToast.permissionAnswered);
    } catch (cause) {
      if (notify) toast.error(t.actionToast.failed);
      const reason =
        cause instanceof CoreTextError && cause.reasonMessage !== undefined
          ? cause
          : cause instanceof Error
            ? cause.message
            : t.needsYou.permissionFailed;
      if (onError) onError(reason);
      else setError(reason);
    } finally {
      setSending(false);
    }
  }

  if (timeline) {
    const disabled =
      request.binding === "reconnecting" || request.answering || sending || !!submitted;
    const label = (option: (typeof request.options)[number]) => {
      const labels: Record<string, string> = {
        allow_once: t.conversation.approvalApprove,
        allow_always: t.conversation.approvalAlwaysApprove,
        reject_once: t.conversation.approvalDecline,
        reject_always: t.conversation.approvalAlwaysDecline,
      };
      return labels[option.kind] ?? option.name;
    };
    const once = request.options.filter(
      (option) => option.kind !== "allow_always" && option.kind !== "reject_always",
    );
    const primary = once.length
      ? once.sort((a, b) => Number(b.kind === "reject_once") - Number(a.kind === "reject_once"))
      : request.options.slice(0, 1);
    const secondary = request.options.filter((option) => !primary.includes(option));
    const focusOption = primary.find((option) => option.kind === "allow_once") ?? primary[0];
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs leading-5">
        {submitted ? (
          <p role="status">
            {t.stints.permissionAnswered}{" "}
            {request.options.find((option) => option.optionId === submitted)?.name ?? submitted}
          </p>
        ) : (
          <>
            <span
              role="status"
              className="inline-flex items-center gap-1 text-attention-foreground"
            >
              <Shield className="size-3" aria-hidden="true" />
              {request.binding === "reconnecting"
                ? t.needsYou.reconnectingPermission
                : t.conversation.waitingApproval}
            </span>
            <span aria-hidden="true">·</span>
            {primary.map((option) => (
              <InlineButton
                key={option.optionId}
                tone={option.kind === "reject_once" ? "muted" : "default"}
                data-permission-primary={option === focusOption ? "" : undefined}
                disabled={disabled}
                aria-disabled={disabled || undefined}
                title={
                  option.kind === "reject_once" && profile?.capabilities.declineEndsTurn
                    ? t.needsYou.declineEndsCurrentTurn
                    : option.name
                }
                aria-description={
                  option.kind === "reject_once" && profile?.capabilities.declineEndsTurn
                    ? t.needsYou.declineEndsCurrentTurn
                    : option.name
                }
                onClick={() => void answer(option.optionId)}
              >
                {label(option)}
              </InlineButton>
            ))}
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InlineButton tone="muted">{t.conversation.approvalMore}</InlineButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end">
            {!submitted &&
              secondary.map((option) => (
                <DropdownMenuItem
                  key={option.optionId}
                  disabled={disabled}
                  aria-description={option.name}
                  onSelect={() => void answer(option.optionId)}
                >
                  {label(option)}
                </DropdownMenuItem>
              ))}
            <DropdownMenuItem onSelect={() => setMoreOpen(true)}>
              {t.conversation.approvalShowDetails}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogContent onKeyDown={(event) => event.stopPropagation()}>
            <DialogTitle>{t.conversation.approvalShowDetails}</DialogTitle>
            <PermissionDetails details={request.details} />
            {profile?.capabilities.declineEndsTurn && (
              <p className="text-attention-foreground">{t.needsYou.declineEndsCurrentTurn}</p>
            )}
          </DialogContent>
        </Dialog>
        {error && (
          <p role="alert" className="warning text-attention-foreground">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (composer) {
    const approve =
      request.options.find((option) => option.kind === "allow_once") ??
      request.options.find((option) => option.kind === "allow_always");
    const decline =
      request.options.find((option) => option.kind === "reject_once") ??
      request.options.find((option) => option.kind === "reject_always");
    const more = request.options.filter((option) => option !== approve && option !== decline);
    const disabled =
      request.binding === "reconnecting" || request.answering || sending || !!submitted;
    return (
      <>
        {request.binding === "reconnecting" && !submitted && (
          <p role="status">{t.needsYou.reconnectingPermission}</p>
        )}
        {profile?.capabilities.declineEndsTurn && <p>{t.needsYou.declineEndsCurrentTurn}</p>}
        {sending && <p role="status">{t.needsYou.answering}</p>}
        {!submitted && !sending && (
          <div data-request-actions className="flex shrink-0 flex-wrap gap-2 py-2">
            {approve && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="primary"
                      disabled={disabled}
                      aria-disabled={disabled || undefined}
                      aria-keyshortcuts="Alt+A"
                      title={`${t.conversation.approvalApprove} (Alt+A)`}
                      data-request-approve
                      data-permission-primary
                      aria-description={approve.name}
                      onClick={() => void answer(approve.optionId)}
                    >
                      {t.conversation.approvalApprove}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t.conversation.approvalApprove} (Alt+A)</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {decline && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={disabled}
                      aria-disabled={disabled || undefined}
                      aria-keyshortcuts="Alt+D"
                      title={`${t.conversation.approvalDecline} (Alt+D)`}
                      data-request-decline
                      aria-description={decline.name}
                      onClick={() => void answer(decline.optionId)}
                    >
                      {t.conversation.approvalDecline}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t.conversation.approvalDecline} (Alt+D)</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {more.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button ref={detailsTrigger} variant="outline" disabled={disabled}>
                    {t.conversation.approvalMore}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top">
                  {more.map((option) => (
                    <DropdownMenuItem
                      key={option.optionId}
                      aria-description={option.name}
                      onSelect={() => void answer(option.optionId)}
                    >
                      {option.kind === "allow_always"
                        ? t.conversation.approvalAlwaysApprove
                        : option.kind === "reject_always"
                          ? t.conversation.approvalAlwaysDecline
                          : option.name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem onSelect={() => setMoreOpen(true)}>
                    {t.conversation.approvalShowDetails}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button ref={detailsTrigger} variant="outline" onClick={() => setMoreOpen(true)}>
                {t.conversation.approvalShowDetails}
              </Button>
            )}
          </div>
        )}
        <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogContent
            returnFocusRef={detailsTrigger}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <DialogTitle>{t.conversation.approvalShowDetails}</DialogTitle>
            <PermissionDetails details={request.details} />
          </DialogContent>
        </Dialog>
        {submitted && (
          <p role="status">
            {t.stints.permissionAnswered}{" "}
            {request.options.find((option) => option.optionId === submitted)?.name ?? submitted}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </>
    );
  }

  return (
    <>
      {request.binding && !submitted && (
        <p role="status">
          {request.binding === "reconnecting"
            ? t.needsYou.reconnectingPermission
            : t.needsYou.waitingPermission}
        </p>
      )}
      {showContext && (
        <>
          <p className="font-medium">{t.review.visualRefresh07.permission}</p>
          <p className="text-muted-foreground">
            {profile && (
              <>
                {t.review.visualRefresh07.agent}: {profile.displayName} ·{" "}
              </>
            )}
            {t.review.visualRefresh07.stint}: <code>{stintId}</code>
          </p>
        </>
      )}
      <PermissionDetails details={request.details} />
      {profile?.capabilities.declineEndsTurn && (
        <p className="warning text-attention-foreground">
          {showContext
            ? t.needsYou.declineEndsTurn(profile.displayName)
            : t.needsYou.declineEndsCurrentTurn}
        </p>
      )}
      {!inline || !submitted ? (
        <div
          data-request-actions={composer ? "" : undefined}
          className={`stint-permission-actions flex flex-wrap gap-2 [&_span]:text-xs ${composer ? "sticky bottom-0 z-10 border-t border-border bg-card py-2" : ""}`}
        >
          {request.options
            .filter(
              (option) =>
                !composer || option.kind === "allow_once" || option.kind === "reject_once",
            )
            .map((option, index) => {
              const kind =
                option.kind === "allow_once"
                  ? t.needsYou.allowOnce
                  : option.kind === "allow_always"
                    ? t.needsYou.allowAlways
                    : t.needsYou.deny;
              const firstAllow = request.options.findIndex(
                (entry) => entry.kind === "allow_once" || entry.kind === "allow_always",
              );
              return (
                <Button
                  type="button"
                  variant={
                    !inline
                      ? option.kind === "allow_once"
                        ? "primary"
                        : "secondary"
                      : index === firstAllow
                        ? "primary"
                        : "outline"
                  }
                  className={
                    !inline
                      ? "h-auto min-h-8 flex-col items-start whitespace-normal py-2 text-left"
                      : undefined
                  }
                  key={option.optionId}
                  title={inline ? kind : undefined}
                  disabled={
                    request.binding === "reconnecting" ||
                    request.answering ||
                    sending ||
                    !!submitted
                  }
                  onClick={() => void answer(option.optionId)}
                >
                  {!inline ? (
                    <>
                      {option.name.trim().toLocaleLowerCase() !==
                        kind.trim().toLocaleLowerCase() && <strong>{kind}</strong>}
                      <span>{option.name}</span>
                    </>
                  ) : (
                    option.name
                  )}
                </Button>
              );
            })}
          {composer &&
            request.options.some(
              (option) => option.kind !== "allow_once" && option.kind !== "reject_once",
            ) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    disabled={
                      request.binding === "reconnecting" ||
                      request.answering ||
                      sending ||
                      !!submitted
                    }
                  >
                    {t.conversation.moreOptions}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top">
                  {request.options
                    .filter(
                      (option) => option.kind !== "allow_once" && option.kind !== "reject_once",
                    )
                    .map((option) => (
                      <DropdownMenuItem
                        key={option.optionId}
                        onSelect={() => void answer(option.optionId)}
                      >
                        {option.name}
                      </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
        </div>
      ) : null}
      {submitted &&
        (!inline ? (
          <p role="status">{t.needsYou.answerSent}</p>
        ) : (
          <p role="status">
            <span className="text-muted-foreground">{t.stints.permissionAnswered}</span>{" "}
            {request.options.find((option) => option.optionId === submitted)?.name ?? submitted}
          </p>
        ))}
      {error && (
        <p role="alert" className="warning text-attention-foreground">
          {error}
        </p>
      )}
    </>
  );
}
