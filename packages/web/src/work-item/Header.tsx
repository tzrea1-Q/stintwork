// SPDX-License-Identifier: Apache-2.0

import { builtInWorkflows } from "@stintwork/core";
import { Maximize2, Minimize2, MoreHorizontal, X } from "lucide-react";
import { m } from "motion/react";
import { type RefObject, useRef, useState } from "react";
import { toast } from "sonner";
import { stageName, workflowName } from "../i18n/workflow-names";
import { MarkShipped } from "../MarkShipped";
import { recoveryStatus } from "../StintRecovery";
import { Button } from "../ui/Button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from "../ui/AlertDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/DropdownMenu";
import { SheetTitle } from "../ui/Sheet";
import { StatusChip } from "../ui/StatusChip";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/Tooltip";
import type { DrawerState } from "./useDrawerState";
export function Header({
  state,
  onDetails,
  detailsButton,
  inspectionButton,
  inspectionOpen,
  onInspect,
}: {
  state: DrawerState;
  onDetails?: () => void;
  detailsButton?: RefObject<HTMLButtonElement>;
  inspectionButton?: RefObject<HTMLButtonElement>;
  inspectionOpen?: boolean;
  onInspect?: () => void;
}) {
  const {
    item,
    milestone,
    onCustomiseWorkflow,
    attentionCount,
    full,
    onFullChange,
    t,
    close,
    refreshing,
    setRefreshAttempt,
    refreshError,
    opener,
    closeButton,
    moreButton,
    customisePending,
    autoFocusing,
    docked,
    workflow,
    stage,
    branch,
    blocked,
  } = state;
  const reviewPending = useRef(false);
  const shippedPending = useRef(false);
  const [shippedOpen, setShippedOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState(false);
  const endPending = useRef(false);
  const canMarkShipped =
    state.localTracker &&
    !item.github &&
    !item.worktreePath &&
    !item.merged &&
    item.activeStint?.status !== "running" &&
    !item.stints.some((stint) => stint.status === "running");
  const canCustomise = !!onCustomiseWorkflow && Object.hasOwn(builtInWorkflows, item.workflow);
  const showReview = !!onDetails && !!item.activeStint && !!item.worktreePath;
  return (
    <m.header
      layout="position"
      className={
        onDetails
          ? "drawer-header shrink-0 border-b border-border px-4 py-3 sm:px-7"
          : "drawer-header relative max-h-[35%] shrink-0 overflow-y-auto px-4 py-4 sm:px-7"
      }
    >
      <div
        className={
          onDetails
            ? "flex min-w-0 flex-wrap items-center gap-2"
            : "flex min-w-0 items-center gap-2"
        }
      >
        {onDetails ? (
          <h2
            className="min-w-0 flex-1 basis-full truncate text-lg font-semibold sm:basis-auto"
            data-truncate
            title={item.title}
          >
            {item.title}
          </h2>
        ) : (
          <code
            className="min-w-0 truncate font-mono text-[length:var(--detail-small-text)] text-muted-foreground"
            data-truncate
            title={item.slug}
          >
            {item.slug}
          </code>
        )}
        {!onDetails &&
          (item.activeStint?.status === "running" ||
            attentionCount > 0 ||
            blocked ||
            (!item.merged && item.stints[0]?.status === "stopped")) && (
            <StatusChip
              status={
                item.activeStint?.status === "running"
                  ? "running"
                  : attentionCount
                    ? "attention"
                    : blocked
                      ? "blocked"
                      : item.merged
                        ? "success"
                        : "stopped"
              }
            >
              {item.activeStint?.status === "running"
                ? (recoveryStatus(item.activeStint, t) ?? t.card.running)
                : attentionCount
                  ? t.card.needsYou(attentionCount)
                  : blocked
                    ? t.card.blocked
                    : item.merged
                      ? t.card.shipped
                      : t.stints.statuses.stopped}
            </StatusChip>
          )}
        {!onDetails && <span className="flex-1" />}
        {onDetails && (
          <Button ref={detailsButton} size="sm" variant="secondary" onClick={onDetails}>
            {t.conversation.details}
          </Button>
        )}
        {onInspect && (
          <Button
            ref={inspectionButton}
            size="sm"
            variant="secondary"
            onClick={onInspect}
            aria-pressed={inspectionOpen}
          >
            {t.conversation.inspect}
          </Button>
        )}
        {(canCustomise ||
          showReview ||
          canMarkShipped ||
          item.activeStint?.status === "running") && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={moreButton}
                    variant="ghost"
                    size="icon"
                    aria-label={t.stints.moreActions}
                  >
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>{t.stints.moreActions}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(event) => {
                if (shippedPending.current) {
                  shippedPending.current = false;
                  event.preventDefault();
                  moreButton.current?.focus();
                  setShippedOpen(true);
                }
                if (endPending.current) {
                  endPending.current = false;
                  event.preventDefault();
                  setEndOpen(true);
                }
                if (reviewPending.current) {
                  reviewPending.current = false;
                  event.preventDefault();
                  moreButton.current?.focus();
                  state.setReviewOpen(true);
                }
                if (customisePending.current) {
                  customisePending.current = false;
                  event.preventDefault();
                  moreButton.current?.focus();
                  onCustomiseWorkflow?.(item.workflow);
                }
              }}
            >
              {item.activeStint?.status === "running" && (
                <DropdownMenuItem
                  onSelect={() => {
                    endPending.current = true;
                  }}
                >
                  {t.conversation.endWithoutApproving}
                </DropdownMenuItem>
              )}
              {canMarkShipped && (
                <DropdownMenuItem
                  onSelect={() => {
                    shippedPending.current = true;
                  }}
                >
                  {t.markShipped.mark}
                </DropdownMenuItem>
              )}
              {showReview && (
                <DropdownMenuItem
                  onSelect={() => {
                    reviewPending.current = true;
                  }}
                >
                  {t.stints.openReview}
                </DropdownMenuItem>
              )}
              {canCustomise && (
                <DropdownMenuItem
                  onSelect={() => {
                    customisePending.current = true;
                  }}
                >
                  {t.planning.palette.customise(workflowName(workflow, t))}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {docked && onFullChange && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-10 shrink-0"
                aria-label={full ? t.stints.collapseDetail : t.stints.expandDetail}
                onClick={() => onFullChange(!full)}
              >
                {full ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {full ? t.stints.collapseDetail : t.stints.expandDetail}
            </TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger
            asChild
            onFocus={(event) => {
              if (autoFocusing.current || !opener.current) event.preventDefault();
            }}
          >
            <Button
              variant="ghost"
              size="icon"
              className="size-10 shrink-0"
              ref={closeButton}
              aria-label={t.stints.closeWorkItem}
              onClick={close}
            >
              <X aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{`Esc${t.stints.returnToPipeline}`}</TooltipContent>
        </Tooltip>
      </div>

      <MarkShipped
        slug={item.slug}
        head={state.mainHead}
        open={shippedOpen}
        onOpenChange={setShippedOpen}
        returnFocus={moreButton}
      />
      <AlertDialog
        open={endOpen}
        onOpenChange={(open) => {
          if (!ending) setEndOpen(open);
        }}
      >
        <AlertDialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            moreButton.current?.focus();
          }}
        >
          <AlertDialogTitle className="mb-3 text-lg font-medium">
            {t.conversation.endWithoutApproving}
          </AlertDialogTitle>
          <p className="mb-4">{t.conversation.endWithoutApprovingDescription}</p>
          {endError && <p role="alert">{t.conversation.actionFailed}</p>}
          <div className="flex gap-2">
            <AlertDialogCancel asChild>
              <Button disabled={ending}>{t.stints.cancel}</Button>
            </AlertDialogCancel>
            <Button
              variant="danger"
              disabled={ending}
              onClick={() => {
                if (ending || !item.activeStint) return;
                setEnding(true);
                setEndError(false);
                void fetch(`/api/stints/${encodeURIComponent(item.activeStint.id)}/stop`, {
                  method: "POST",
                })
                  .then((response) => {
                    if (!response.ok) throw new Error();
                    toast.success(t.actionToast.stintStopped);
                    setEndOpen(false);
                  })
                  .catch(() => {
                    toast.error(t.actionToast.failed);
                    setEndError(true);
                  })
                  .finally(() => setEnding(false));
              }}
            >
              {t.conversation.endWithoutApproving}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      {refreshing && (
        <p role="status" className="px-4 text-sm text-muted-foreground sm:px-7">
          {t.board.githubStatus.pending}
        </p>
      )}
      {refreshError && (
        <div className="px-4 text-sm text-attention-foreground sm:px-7">
          <p role="alert">{refreshError}</p>
          <Button variant="secondary" onClick={() => setRefreshAttempt((count) => count + 1)}>
            {t.board.githubStatus.retry}
          </Button>
        </div>
      )}
      {onDetails ? (
        <p
          className="mt-1 min-w-0 truncate text-xs text-muted-foreground"
          data-truncate
          title={[
            workflowName(workflow, t),
            milestone?.name ?? item.milestone ?? t.stints.noMilestone,
            stage ? stageName(workflow, stage, t) : null,
            branch,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          {[
            workflowName(workflow, t),
            milestone?.name ?? item.milestone ?? t.stints.noMilestone,
            stage ? stageName(workflow, stage, t) : null,
            branch,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : (
        <div className="drawer-identity my-3 min-w-0">
          {docked ? (
            <h2
              className="truncate text-lg font-semibold leading-tight tracking-[var(--detail-heading-tracking)]"
              data-truncate
              title={item.title}
            >
              {item.title}
            </h2>
          ) : (
            <SheetTitle
              className="truncate text-lg font-semibold leading-tight tracking-[var(--detail-heading-tracking)]"
              data-truncate
              title={item.title}
            >
              {item.title}
            </SheetTitle>
          )}
          <div className="mb-3 mt-2 flex min-w-0 items-center gap-2">
            <p
              className="min-w-0 flex-1 truncate text-[length:var(--detail-small-text)] text-muted-foreground"
              data-truncate
              title={`${workflowName(workflow, t)} · ${milestone?.name ?? item.milestone ?? t.stints.noMilestone}${stage ? ` · ${stageName(workflow, stage, t)}` : ""}`}
            >
              {workflowName(workflow, t)} ·{" "}
              {milestone?.name ?? item.milestone ?? t.stints.noMilestone}
              {stage && <> · {stageName(workflow, stage, t)}</>}
            </p>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {branch && (
              <code
                className="min-w-0 truncate rounded-full bg-card px-2 py-1 font-mono text-[length:var(--detail-tiny-text)]"
                data-truncate
                title={branch}
              >
                {branch}
              </code>
            )}
          </div>
        </div>
      )}
    </m.header>
  );
}
