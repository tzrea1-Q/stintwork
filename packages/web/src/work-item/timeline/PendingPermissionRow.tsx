// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelinePendingApprovalRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingApprovalActions.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ApprovalText.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { Clock, File, SquareTerminal, Wrench } from "lucide-react";
import type { Ref } from "react";
import { useLanguage } from "../../i18n/language";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/DropdownMenu";

export function PendingPermissionRow({
  kind,
  subject,
  state,
  error,
  options,
  onAnswer,
  onDetails,
  approveRef,
  agent,
  requestId,
  requestKey,
  disabled = false,
}: {
  kind: "command" | "file" | "other";
  subject: string;
  state: "waiting" | "answering" | "failed";
  error?: string;
  options: { id: string; label: string; kind: string }[];
  onAnswer: (optionId: string) => void;
  onDetails?: () => void;
  approveRef?: Ref<HTMLButtonElement>;
  agent: string;
  requestId?: string;
  requestKey?: string;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  const approve = options.find((option) => option.kind === "allow-once");
  const decline = options.find((option) => option.kind === "reject-once");
  const remaining = options.filter((option) => option !== approve && option !== decline);
  const Icon = kind === "command" ? SquareTerminal : kind === "file" ? File : Wrench;
  const busy = state === "answering";
  const unavailable = busy || disabled;
  const buttonClass = "cursor-pointer hover:underline disabled:cursor-default disabled:opacity-50";
  return (
    <section
      data-permission-key={requestKey}
      data-permission-id={requestId}
      className="min-w-0"
      aria-label={agent}
      aria-busy={busy}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span
          data-truncate
          title={subject}
          className="min-w-0 truncate font-mono text-(length:--conversation-row-font-size) text-foreground"
        >
          {subject}
        </span>
      </div>
      <div className="ml-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-(length:--conversation-row-font-size)">
        <button
          type="button"
          disabled={unavailable}
          aria-busy={busy}
          className="inline-flex items-center gap-1 text-attention-foreground hover:underline"
          onClick={() => {
            const target = document.querySelector<HTMLButtonElement>(
              "[data-permission-panel] [data-permission-primary]",
            );
            target?.scrollIntoView?.({ block: "nearest" });
            target?.focus({ preventScroll: true });
          }}
        >
          <Clock aria-hidden="true" className="size-3" />
          {busy ? t.conversation.permissionAnswering : t.conversation.waitingApproval}
        </button>
        {options.length > 0 && (
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
        )}
        {decline && (
          <button
            type="button"
            data-permission-decline
            aria-keyshortcuts="Alt+D"
            aria-description={decline.label}
            className={`${buttonClass} text-muted-foreground`}
            disabled={unavailable}
            aria-disabled={unavailable || undefined}
            aria-busy={busy}
            onClick={() => onAnswer(decline.id)}
          >
            {t.conversation.decline}
          </button>
        )}
        {approve && (
          <button
            data-permission-primary
            aria-keyshortcuts="Alt+A"
            aria-description={approve.label}
            ref={approveRef}
            type="button"
            className={`${buttonClass} font-medium text-foreground`}
            disabled={unavailable}
            aria-disabled={unavailable || undefined}
            aria-busy={busy}
            onClick={() => onAnswer(approve.id)}
          >
            {t.conversation.permissionApprove}
          </button>
        )}
        {(remaining.length > 0 || onDetails) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={`${buttonClass} text-muted-foreground`}
                disabled={unavailable}
                aria-busy={busy}
              >
                {t.conversation.permissionMore}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top">
              {remaining.map((option) => (
                <DropdownMenuItem key={option.id} onSelect={() => onAnswer(option.id)}>
                  {option.label}
                </DropdownMenuItem>
              ))}
              {onDetails && (
                <DropdownMenuItem onSelect={onDetails}>
                  {t.stints.preparation.details}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {state === "failed" && error && (
        <p role="alert" className="ml-6 text-xs text-attention-foreground">
          {error}
        </p>
      )}
    </section>
  );
}
