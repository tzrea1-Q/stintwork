// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  permissionPlanDetails,
  stintSettings,
  isPermissionLevel,
  stageAgent,
  type PermissionLevel,
  type HandoffUnresolvedAttentionItem,
} from "@stintwork/core";
import { permissionSubject } from "../permission-subject";
import { ComposerBanner } from "../ComposerBanner";
import { agentName } from "../../agent-name";
import { HandoffAnswer } from "../../HandoffAnswer";
import { eventError, useErrorText, useLanguage } from "../../i18n/language";
import { MemoryProposal } from "../../MemoryProposal";
import { Button } from "../../ui/Button";
import { AgentIcon } from "../../ui/AgentIcon";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { Composer } from "../Composer";
import { PermissionMenu } from "../ModelPickerFooter";
import { CloseStageCard } from "./CloseStageCard";
import { NextStartBanner } from "./NextStartBanner";
import { SequenceBanner } from "./SequenceBanner";
import { ReviewRound } from "./ReviewRound";
import type { DrawerState } from "../useDrawerState";
import { developerRequests, type DeveloperRequest } from "./queue";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";
import { stageName } from "../../i18n/workflow-names";
import { StintRecovery } from "../../StintRecovery";
import { StageBriefPreview, TicketBriefPreview } from "../../BriefPreview";
import { ShipActions } from "../../ShipActions";
import { PermissionAnswer } from "../../PermissionAnswer";
import { ApprovalText } from "../ApprovalText";

function HandoffRequest({
  handoff,
  active,
  onSuccess,
}: {
  handoff: HandoffUnresolvedAttentionItem;
  active: boolean;
  onSuccess: () => void;
}) {
  const [error, setError] = useErrorText();
  return (
    <div data-request-scroll className="min-h-0 overflow-y-auto p-1 [overflow-wrap:anywhere]">
      <HandoffAnswer item={handoff} onSuccess={onSuccess} onError={setError} canResolve={!active} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function SendAgain({
  stintId,
  replyId,
  text,
  onSuccess,
}: {
  stintId: string;
  replyId: string;
  text: string;
  onSuccess: () => void;
}) {
  const { t } = useLanguage();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function send() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/stints/${encodeURIComponent(stintId)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: replyId, text }),
      });
      if (!response.ok) throw new Error();
      onSuccess();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <Button type="button" variant="outline" disabled={pending} onClick={() => void send()}>
        {t.conversation.sendAgain}
      </Button>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </div>
  );
}

function IdleComposer({ state }: { state: DrawerState }) {
  const { item, t } = state;
  const current =
    item.permissionLevel ??
    item.nextStart?.settings.permissionLevel ??
    state.projectPermissionLevel ??
    "edit-freely";
  const [level, setLevel] = useState<PermissionLevel>(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => setLevel(current), [current]);
  const agent =
    item.nextStart?.agent ??
    item.stints.at(-1)?.agent ??
    (item.stage
      ? stageAgent(item, item.stage, state.agents, state.workflows)
      : state.workflow.defaultAgent);
  const name = agentName(agent, state.agents);
  const model = item.nextStart?.settings.model || name;
  const locked =
    item.nextStart && ["ready", "starting", "uncertain"].includes(item.nextStart.state);
  async function change(value: PermissionLevel) {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.slug)}/permission-level`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ permissionLevel: value }),
        },
      );
      if (!response.ok) throw new Error();
      setLevel(value);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="shrink-0 rounded-lg border border-input bg-background p-2" data-composer-footer>
      <p className="whitespace-nowrap px-2 pt-1 text-sm text-muted-foreground">
        {t.conversation.repliesAfterStart}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1" data-composer-controls>
        <button
          type="button"
          disabled
          aria-label={t.stints.modelPicker.model}
          className="inline-flex h-7 min-w-0 max-w-full shrink-0 items-center gap-1 rounded-md border border-border px-2 text-base sm:max-w-70"
        >
          <span className="shrink-0">
            <AgentIcon agent={agent} name={name} />
          </span>
          <span className="max-w-56 min-w-0 truncate font-medium" data-truncate title={model}>
            {model}
          </span>
          <ChevronDown className="size-3.5 shrink-0" />
        </button>
        <PermissionMenu
          value={level}
          disabled={!!locked}
          onChange={(value) => void change(value)}
        />
      </div>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </div>
  );
}

function responseKey(request: DeveloperRequest) {
  return request.kind === "permission"
    ? JSON.stringify([request.id, request.request.requestId, request.request.attemptId])
    : request.id;
}

export function RequestArea({
  state,
  onOptimisticReply,
}: {
  state: DrawerState;
  onOptimisticReply?: (
    reply: { stintId: string; id: string; text: string },
    rejected?: boolean,
  ) => void;
}) {
  const { item, workflows, t } = state;
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const allRequests = developerRequests(item, workflows, state.attentionItems);
  const requests = allRequests.filter((request) => !answered.has(responseKey(request)));
  useEffect(() => {
    setAnswered((previous) => {
      const remaining = new Set(
        [...previous].filter((id) => allRequests.some((request) => responseKey(request) === id)),
      );
      return remaining.size === previous.size ? previous : remaining;
    });
  });
  const [selected, setSelected] = useState(() =>
    new URL(window.location.href).searchParams.get("request"),
  );
  const [error, setError] = useErrorText();
  const panel = useRef<HTMLElement>(null);
  const area = useRef<HTMLElement>(null);
  const previousRequests = useRef<Set<string> | null>(null);
  const [questionReady, setQuestionReady] = useState(false);
  const [questionInput, setQuestionInput] = useState<{
    value: string;
    disabled: boolean;
    placeholder: string;
    change: (value: string) => void;
  }>();
  useEffect(() => {
    const select = (event: Event) => setSelected((event as CustomEvent<string>).detail);
    window.addEventListener("stintwork:request", select);
    return () => window.removeEventListener("stintwork:request", select);
  }, []);
  const index = Math.max(
    0,
    requests.findIndex((request) => request.id === selected),
  );
  const current = requests[index];
  const advance = () => {
    setAnswered((previous) => new Set([...previous, responseKey(current)]));
    setSelected((id) => (id === current.id ? null : id));
  };
  const currentId = current?.id;
  const switched = useRef(false);
  function select(id: string) {
    switched.current = true;
    setSelected(id);
  }
  useLayoutEffect(() => {
    if (area.current) area.current.scrollTop = 0;
    if (currentId === `reply:${item.activeStint?.id}` && selected === currentId) {
      document.querySelector<HTMLTextAreaElement>("[data-composer-reply]")?.focus();
    } else if (switched.current) {
      (panel.current ?? area.current)?.focus({ preventScroll: true });
    }
    switched.current = false;
  }, [currentId, selected, item.activeStint?.id]);
  const active = item.activeStint;
  const openIds = requests
    .filter((request) => request.kind === "permission" || request.kind === "question")
    .map((request) => request.id);
  useEffect(() => {
    const arrived = previousRequests.current
      ? openIds.some((id) => !previousRequests.current?.has(id))
      : selected === current?.id;
    previousRequests.current = new Set(openIds);
    const composer = document.querySelector<HTMLTextAreaElement>("[data-composer-reply]");
    if (
      arrived &&
      composer &&
      document.activeElement !== composer &&
      !composer.value &&
      (current?.kind === "permission" || current?.kind === "question")
    ) {
      (
        panel.current?.querySelector<HTMLElement>("[data-request-approve]:not(:disabled)") ??
        panel.current
      )?.focus({ preventScroll: true });
    }
  });
  const RequestAttachment = active ? ComposerBanner.Attachment : Fragment;
  const closeRequest = requests.find((request) => request.kind === "close-stage");
  function jump(kind: "permission" | "question" | "reply" | "working") {
    const target = requests.find((request) => request.kind === kind);
    if (target) select(target.id);
    else if (kind === "reply" || kind === "working") {
      const rows = document.querySelectorAll<HTMLElement>(
        kind === "reply" ? ".stint-event-developer_message" : ".stint-event-message",
      );
      const row = rows.item(rows.length - 1);
      if (row) {
        row.tabIndex = -1;
        row.scrollIntoView({ block: "center" });
        row.focus();
      }
    }
  }
  const recovery = requests.find((request) => request.kind === "recovery");
  const ship = requests.find((request) => request.kind === "ship");
  const starting = item.nextStart?.state === "ready" || item.nextStart?.state === "starting";
  const sequenceReply = current?.kind === "reply" && item.sequence?.state === "waiting";
  const inlineRequest =
    current &&
    (current.kind === "permission" ||
      current.kind === "question" ||
      current.kind === "memory-proposal" ||
      current.kind === "handoff-unresolved" ||
      current.kind === "resend" ||
      current.kind === "reply");
  const count = t.conversation.requestCount(index + 1, requests.length);
  const context = active
    ? `${agentName(active.agent, state.agents)} · ${t.review.visualRefresh07.stint}: ${active.id}`
    : undefined;
  const pager = requests.length ? (
    <span className="flex shrink-0 items-center justify-end">
      <span className="flex items-center gap-1">
        {requests.length > 1 && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="xs"
                  className="w-6 px-0"
                  variant="ghost"
                  aria-label={t.conversation.previousRequest}
                  disabled={index === 0}
                  onClick={() => select(requests[index - 1].id)}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.conversation.previousRequest}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        <span role="status" aria-live="polite" aria-label={count} aria-atomic="true">
          {count}
        </span>
        {requests.length > 1 && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="xs"
                  className="w-6 px-0"
                  variant="ghost"
                  aria-label={t.conversation.nextRequest}
                  disabled={index === requests.length - 1}
                  onClick={() => select(requests[index + 1].id)}
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.conversation.nextRequest}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </span>
    </span>
  ) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        ref={area}
        tabIndex={-1}
        data-request-id={currentId}
        data-request-section
        aria-label={t.conversation.requests}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&>[data-slot=composer-banner-attachment]:last-child]:mb-0"
      >
        <div className="shrink-0 [&>[data-slot=composer-banner-attachment]:last-child]:mb-0">
          {!item.recoveryCleanupBlocked && item.reviewRound?.phase !== "waiting" && (
            <ReviewRound state={state} />
          )}
          {starting && (!item.reviewRound || item.reviewRound.phase === "waiting") && (
            <NextStartBanner key={item.nextStart?.startId} state={state} />
          )}
        </div>
        {/* Keep pending operations and refusals scoped to their request across switches. */}
        {recovery && (
          <div
            key={recovery.id}
            hidden={current !== recovery}
            className="shrink-0"
            data-request-body
          >
            {current === recovery && pager}
            {recovery.mode === "retry" ? (
              <NextStartBanner
                key={JSON.stringify([
                  item.nextStart?.attempts.at(-1)?.id,
                  item.nextStart?.state,
                  item.nextStart?.lastFailure?.code,
                ])}
                state={state}
              />
            ) : (
              <SequenceBanner state={state} />
            )}
          </div>
        )}
        {current?.kind === "restart" && (
          <div className="shrink-0 [overflow-wrap:anywhere]" data-request-body>
            {pager}
            {current.stint.status === "preparation-failed" ? (
              <p role="alert" className="whitespace-pre-wrap text-attention-foreground">
                {t.conversation.nextStart.preparationFailed} ·{" "}
                {agentName(current.stint.agent, state.agents)}
                {current.stint.error &&
                  `
${eventError(current.stint.errorMessage, current.stint.error, t)}`}
              </p>
            ) : (
              <StintRecovery stint={current.stint} variant="inline" />
            )}
            {state.nextTicket ? (
              <TicketBriefPreview
                conversational
                item={item}
                ticket={state.nextTicket}
                workflows={workflows}
                githubReadOnly={state.githubReadOnly}
              />
            ) : (
              <StageBriefPreview
                conversational
                item={item}
                agents={state.agents}
                workflows={workflows}
                githubReadOnly={state.githubReadOnly}
              />
            )}
          </div>
        )}
        {ship && (
          <div hidden={current !== ship} className="shrink-0" data-request-body>
            {current === ship && pager}
            <ShipActions
              key={JSON.stringify([
                ship.id,
                state.mainBranch,
                item.pullRequest?.url,
                item.pullRequest?.headCommit,
                item.pullRequest?.base,
              ])}
              item={item}
              mainBranch={state.mainBranch}
              workflows={workflows}
              onPausePolling={state.setShipPaused}
              visible={current === ship && !state.reviewOpen}
            />
          </div>
        )}
        {/* Keep in-progress gate choices when switching to a blocker. */}
        {closeRequest && (
          <div
            hidden={current !== closeRequest}
            className="shrink-0 [&>[data-slot=composer-banner-attachment]]:mb-0"
          >
            <CloseStageCard
              key={closeRequest.id}
              visible={current === closeRequest}
              state={state}
              onJump={jump}
              onSelect={() => setSelected(closeRequest.id)}
              openRequest={selected === closeRequest.id}
              pager={current?.kind === "close-stage" ? pager : undefined}
            />
          </div>
        )}
        {sequenceReply && <SequenceBanner state={state} pager={pager} />}
        {inlineRequest && !sequenceReply && (
          <RequestAttachment
            {...(active
              ? {
                  className:
                    current.kind === "question"
                      ? "min-h-0 max-h-full shrink-0 mb-0"
                      : "min-h-min shrink-0 mb-0",
                }
              : {})}
          >
            <ComposerBanner.Root
              detached
              className={
                current.kind === "permission" &&
                permissionPlanDetails(current.request.details) === undefined
                  ? "min-h-36 max-h-[min(40dvh,14rem)]"
                  : "min-h-0 max-h-[max(40dvh,9rem)] [&:has([data-plan-revising])]:max-h-none"
              }
              density="spacious"
              variant={
                current.kind === "memory-proposal" || current.kind === "permission"
                  ? "warning"
                  : "default"
              }
            >
              <section
                aria-label={t.needsYou.yourAttention}
                ref={panel}
                tabIndex={-1}
                data-request-body
                data-permission-id={current.kind === "permission" ? current.id : undefined}
                className="flex min-h-0 flex-1 flex-col"
                onKeyDown={(event) => {
                  if (
                    event.repeat ||
                    !event.currentTarget.contains(event.target as Node) ||
                    !event.altKey ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    (event.target as HTMLElement).closest(
                      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
                    )
                  )
                    return;
                  const action =
                    event.code === "KeyA"
                      ? "approve"
                      : event.code === "KeyD"
                        ? "decline"
                        : undefined;
                  if (!action) return;
                  const button = panel.current?.querySelector<HTMLButtonElement>(
                    `[data-request-${action}]`,
                  );
                  if (button && !button.disabled) {
                    event.preventDefault();
                    button.click();
                  }
                }}
              >
                {current.kind === "resend" && active && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <strong>{t.conversation.deliveryUncertain}</strong>
                      {pager}
                    </div>
                    <p
                      data-request-scroll
                      className="min-h-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]"
                    >
                      {current.text}
                    </p>
                    <SendAgain
                      key={current.id}
                      stintId={active.id}
                      replyId={current.replyId}
                      text={current.text}
                      onSuccess={advance}
                    />
                  </>
                )}
                {current.kind === "handoff-unresolved" && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <strong className="[overflow-wrap:anywhere]">
                        {t.needsYou.unresolvedHandoff} ·{" "}
                        {current.handoff.ticket === null
                          ? t.conversation.closeStage.stintLabel(current.handoff.stintId)
                          : t.needsYou.ticket(current.handoff.ticket, !!item.github)}
                      </strong>
                      {pager}
                    </div>
                    <HandoffRequest
                      key={current.id}
                      handoff={current.handoff}
                      active={!!active}
                      onSuccess={advance}
                    />
                  </>
                )}
                {current.kind === "reply" && active && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {t.conversation.agentWaiting(agentName(active.agent, state.agents))}
                    </span>
                    {pager}
                  </div>
                )}
                {(current.kind === "permission" || current.kind === "question") && active && (
                  <div className="flex shrink-0 items-center justify-between gap-2 text-muted-foreground">
                    <p className="min-w-0 truncate" data-truncate title={context}>
                      {context}
                    </p>
                    {(current.kind === "question" ||
                      permissionPlanDetails(current.request.details) === undefined) &&
                      pager}
                  </div>
                )}
                {current.kind === "permission" &&
                  active &&
                  permissionPlanDetails(current.request.details) === undefined && (
                    <>
                      <div
                        data-request-scroll
                        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
                      >
                        <div className="min-w-0">
                          <span
                            className="block truncate"
                            data-truncate
                            title={`${t.conversation.waitingApproval} · ${permissionSubject(current.request, undefined, active.events).split("\n")[0]}`}
                          >
                            {t.conversation.waitingApproval} ·{" "}
                            {
                              permissionSubject(current.request, undefined, active.events).split(
                                "\n",
                              )[0]
                            }
                          </span>
                          <ApprovalText
                            text={permissionSubject(current.request, undefined, active.events)}
                          />
                        </div>
                      </div>
                      <PermissionAnswer
                        composer
                        onSuccess={advance}
                        stintId={active.id}
                        request={current.request}
                        profile={state.agents.find((agent) => agent.id === active.agent)}
                      />
                    </>
                  )}
                {current.kind === "question" && active && (
                  <QuestionPanel
                    key={current.id}
                    stintId={active.id}
                    request={current.request}
                    onReady={setQuestionReady}
                    onInput={setQuestionInput}
                    onAnswered={advance}
                  />
                )}
                {current.kind === "permission" &&
                  active &&
                  permissionPlanDetails(current.request.details) !== undefined && (
                    <PlanCard
                      key={responseKey(current)}
                      stintId={active.id}
                      request={current.request}
                      onAnswered={advance}
                      permissionLevel={(() => {
                        const level = stintSettings(
                          active.events,
                          active.brief.permissionLevel ?? "edit-freely",
                        ).applied.permissionLevel;
                        return isPermissionLevel(level) ? level : "edit-freely";
                      })()}
                      pager={pager}
                      stage={
                        state.stage
                          ? {
                              name: stageName(state.workflow, state.stage, t),
                              column: state.stage.column,
                            }
                          : undefined
                      }
                    />
                  )}
                {current.kind === "memory-proposal" && (
                  <>
                    <MemoryProposal
                      key={current.proposal.id}
                      item={current.proposal}
                      onError={setError}
                      onSuccess={advance}
                      variant="inline"
                      showDetails={false}
                      collapsibleDiff
                      requestPanel
                      pager={pager}
                    />
                    {error && <p role="alert">{error}</p>}
                  </>
                )}
              </section>
            </ComposerBanner.Root>
          </RequestAttachment>
        )}
      </section>
      {active ? (
        <div className="shrink-0">
          <Composer
            key={active.id}
            stint={active}
            recoveryBlocked={item.recoveryCleanupBlocked}
            agent={agentName(active.agent, state.agents)}
            agents={state.agents}
            onOptimisticReply={onOptimisticReply}
            requestKind={
              current?.kind === "question"
                ? "question"
                : current?.kind === "permission"
                  ? permissionPlanDetails(current.request.details) !== undefined
                    ? "plan"
                    : "permission"
                  : undefined
            }
            question={
              current?.kind === "question"
                ? { form: `question-${active.id}`, ready: questionReady, input: questionInput }
                : undefined
            }
          />
        </div>
      ) : (
        <IdleComposer key={item.slug} state={state} />
      )}
    </div>
  );
}
