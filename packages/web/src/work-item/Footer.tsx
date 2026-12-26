// SPDX-License-Identifier: Apache-2.0

import { stageAgent } from "@stintwork/core";
import { m } from "motion/react";
import { useEffect, useRef } from "react";
import { agentName } from "../agent-name";
import { StageBriefPreview, TicketBriefPreview, useBriefPreviewStarting } from "../BriefPreview";
import { stageName } from "../i18n/workflow-names";
import { Button } from "../ui/Button";
import { nextStartPreventsManualStart } from "./next-start";
import { developerRequests } from "./requests/queue";
import { RequestArea } from "./requests/RequestArea";
import { RestoreWorktreeCard } from "./requests/RestoreWorktreeCard";
import type { DrawerState } from "./useDrawerState";
export function showStartCard({
  conversation,
  active,
  start,
  requests,
  starting,
  message,
}: {
  conversation: boolean;
  active: boolean;
  start: boolean;
  requests: boolean;
  starting: boolean;
  message: boolean;
}) {
  return conversation && !active && start && !requests && !starting && !message;
}

export function Footer({
  state,
  conversation = false,
  onOptimisticReply,
}: {
  state: DrawerState;
  conversation?: boolean;
  onOptimisticReply?: (
    reply: { stintId: string; id: string; text: string },
    rejected?: boolean,
  ) => void;
}) {
  const {
    item,
    workflows,
    githubReadOnly,
    t,
    ticketNumber,
    setReviewOpen,
    workflow,
    stage,
    showStageAction,
    nextTicket,
    gateAction,
    activeTab,
    approvePrimary,
    reviewPrimary,
    startPrimary,
  } = state;
  const starting = useBriefPreviewStarting();
  const wasMissing = useRef(!!item.missingWorktree);
  useEffect(() => {
    if (wasMissing.current && !item.missingWorktree && conversation) {
      // The request section is empty when the next step is to start a stint.
      const next =
        document.querySelector<HTMLElement>("[data-start-card] button:enabled") ??
        document.querySelector<HTMLElement>("[data-request-section]");
      next?.focus({ preventScroll: true });
    }
    wasMissing.current = !!item.missingWorktree;
  }, [item.missingWorktree, conversation]);
  if (conversation && item.merged) return null;
  const requests = conversation ? developerRequests(item, workflows, state.attentionItems) : [];
  const restart = requests.some(({ kind }) => kind === "restart");
  const nextPending =
    !!item.nextStart &&
    ["ready", "starting", "blocked", "failed", "uncertain"].includes(item.nextStart.state);
  const nextWorking = !!item.nextStart && ["ready", "starting"].includes(item.nextStart.state);
  const requestsPending =
    conversation && (requests.length > 0 || nextPending || item.sequence?.state === "waiting");
  const composer = conversation && (!starting || item.hasCloseStageProgress);
  const stageAction =
    !item.missingWorktree &&
    showStageAction &&
    !item.conflictMerge &&
    !restart &&
    !(conversation && stage?.gate === "merge") &&
    !(conversation && item.reviewRound?.reason === "report-invalid") &&
    !nextStartPreventsManualStart(item.nextStart, item.reviewRound) &&
    !(conversation && !nextPending && item.stints.length === 0 && !item.activeStint);
  const message =
    (activeTab !== "overview" || item.merged) && (gateAction.message || gateAction.error);
  const startCard = showStartCard({
    conversation,
    active: !!item.activeStint,
    start: !item.missingWorktree && !item.conflictMerge && !!(stageAction || nextTicket),
    requests: !!requestsPending,
    starting,
    message: !!(gateAction.message || gateAction.error),
  });
  if (!composer && !stageAction && !nextTicket && !approvePrimary && !item.worktreePath && !message)
    return gateAction.confirmationDialog;
  const secondaryActions = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [&_.brief-action]:contents [&_.brief-action>p]:order-last [&_.brief-action>p]:min-w-0 [&_.brief-action>p]:basis-full [&_.brief-action>p]:truncate [&_.brief-action>p]:text-xs">
      {stageAction && item.sequence?.state !== "paused" && (
        <section
          aria-label={t.stints.stageStintSection}
          className={
            startPrimary && !requestsPending
              ? "footer-primary contents [&_.brief-action]:mb-0 [&_.brief-action>button]:border-transparent [&_.brief-action>button]:bg-primary [&_.brief-action>button]:text-primary-foreground"
              : "contents [&_.brief-action]:mb-0"
          }
        >
          <h3 className="sr-only">
            {t.stints.stageStint(stage ? stageName(workflow, stage, t) : "")}
          </h3>
          <StageBriefPreview
            conversational={conversation}
            item={item}
            agents={state.agents}
            workflows={workflows}
            githubReadOnly={githubReadOnly}
          />
        </section>
      )}
      {nextTicket && !item.conflictMerge && !restart && item.sequence?.state !== "paused" && (
        <div
          className={
            startPrimary && !requestsPending
              ? "footer-primary contents [&_.brief-action]:mb-0 [&_.brief-action>button]:border-transparent [&_.brief-action>button]:bg-primary [&_.brief-action>button]:text-primary-foreground"
              : "contents [&_.brief-action]:mb-0"
          }
        >
          <span
            className="order-first block min-w-0 basis-full truncate"
            data-truncate
            title={`${t.stints.nextTicket}: ${ticketNumber(nextTicket.number)} · ${nextTicket.title}`}
          >
            {t.stints.nextTicket}: {ticketNumber(nextTicket.number)} · {nextTicket.title}
          </span>
          <TicketBriefPreview
            conversational={conversation}
            item={item}
            ticket={nextTicket}
            workflows={workflows}
            githubReadOnly={githubReadOnly}
          />
        </div>
      )}
      {!conversation && !item.conflictMerge && approvePrimary && stage && (
        <Button
          variant="primary"
          size="sm"
          disabled={gateAction.saving || !!gateAction.message || gateAction.refreshNeeded}
          onClick={() => void gateAction.act(stage.id, "approve")}
        >
          {t.stints.approve(stageName(workflow, stage, t))}
        </Button>
      )}
      {(activeTab !== "overview" || item.merged) && gateAction.message && (
        <p role="status">{gateAction.message}</p>
      )}
      {(activeTab !== "overview" || item.merged) && gateAction.error && (
        <p role="alert">{gateAction.error}</p>
      )}
      {!conversation && item.worktreePath && (
        <Button
          variant={reviewPrimary && !item.conflictMerge ? "primary" : "secondary"}
          size="sm"
          onClick={() => setReviewOpen(true)}
        >
          {t.stints.openReview}
        </Button>
      )}
    </div>
  );
  return (
    <m.footer
      layout="position"
      className={
        conversation
          ? "drawer-footer relative flex max-h-[45%] min-h-0 shrink-0 flex-col overflow-hidden lg:max-h-[60%] [&:where(:has([data-permission-id],[data-request-body],[data-gate-card]))]:max-h-[60%] [&:has([data-plan-approval],[data-ticket-scope])]:max-h-[80%] [&:has([data-plan-expanded=true])]:!max-h-none [&:has([data-plan-expanded=true])]:shrink [&:has([data-queued-replies])]:max-h-[80%] border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-7"
          : "drawer-footer relative max-h-[40%] shrink-0 overflow-y-auto border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-7"
      }
    >
      {gateAction.confirmationDialog}
      <div
        className={
          conversation ? "mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col" : undefined
        }
      >
        {startCard &&
          stage &&
          (() => {
            const heading = nextTicket
              ? `${t.conversation.next} · ${t.stints.briefTicket(nextTicket.number, !!item.github)} · ${nextTicket.title}`
              : `${t.conversation.next} · ${stageName(workflow, stage, t)}`;
            const description = `${agentName(stageAgent(item, stage.id, state.agents, workflows), state.agents)} · ${t.conversation.stageOutput[stage.column]}`;
            return (
              <div
                data-start-card
                className="flex min-w-0 flex-col gap-3 rounded-xl border border-input bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-medium text-foreground"
                    data-truncate
                    title={heading}
                  >
                    {heading}
                  </p>
                  <p
                    className="truncate text-xs text-muted-foreground"
                    data-truncate
                    title={description}
                  >
                    {description}
                  </p>
                </div>
                <div className="shrink-0 [&_.brief-action]:mb-0 [&_.brief-action]:block [&_.brief-action>button]:w-full [&_.brief-action>button]:border-transparent [&_.brief-action>button]:bg-primary [&_.brief-action>button]:text-primary-foreground">
                  {nextTicket ? (
                    <TicketBriefPreview
                      conversational
                      hideCaption
                      item={item}
                      ticket={nextTicket}
                      workflows={workflows}
                      githubReadOnly={githubReadOnly}
                    />
                  ) : (
                    <StageBriefPreview
                      conversational
                      hideCaption
                      item={item}
                      agents={state.agents}
                      workflows={workflows}
                      githubReadOnly={githubReadOnly}
                    />
                  )}
                </div>
              </div>
            );
          })()}
        {composer &&
          (item.missingWorktree ? (
            <RestoreWorktreeCard state={state} />
          ) : (
            <RequestArea state={state} onOptimisticReply={onOptimisticReply} />
          ))}
        {!conversation &&
          !item.missingWorktree &&
          !startCard &&
          !nextWorking &&
          ((stageAction && item.sequence?.state !== "paused") ||
            (nextTicket && !item.conflictMerge && !restart && item.sequence?.state !== "paused") ||
            (!conversation && !!approvePrimary && !!stage && !item.conflictMerge) ||
            !!message ||
            (!conversation && !!item.worktreePath)) &&
          ((requestsPending && !item.activeStint) ||
            ((!requestsPending || starting) && (!composer || !item.activeStint))) && (
            <div data-request-secondary className={requestsPending ? "shrink-0 pt-2" : undefined}>
              {secondaryActions}
            </div>
          )}
      </div>
    </m.footer>
  );
}
