// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { sourceLabel } from "../../source-label";
import {
  activeStints,
  type Stint,
  type HandoffUnresolvedAttentionItem,
  isPermissionLevel,
  type PermissionLevel,
  pendingStintPermissions,
  permissionPlanDetails,
  stageAgent,
  stintSettings,
} from "@stintwork/core";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { StageBriefPreview, TicketBriefPreview } from "../../BriefPreview";
import { HandoffAnswer } from "../../HandoffAnswer";
import { eventError, useErrorText, useLanguage } from "../../i18n/language";
import { stageName } from "../../i18n/workflow-names";
import { MemoryProposal } from "../../MemoryProposal";
import { ShipActions } from "../../ShipActions";
import { StintRecovery } from "../../StintRecovery";
import { AgentIcon } from "../../ui/AgentIcon";
import { Button } from "../../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/DropdownMenu";
import { postReply } from "../reply";
import { Composer } from "../Composer";
import { ComposerBanner } from "../ComposerBanner";
import { PermissionMenu } from "../ModelPickerFooter";
import type { DrawerState } from "../useDrawerState";
import { CloseStageCard } from "./CloseStageCard";
import { ConflictMergeRequest } from "./ConflictMergeRequest";
import { NextStartBanner } from "./NextStartBanner";
import { PermissionPanel } from "./PermissionPanel";
import { PlanCard } from "./PlanCard";
import { QuestionPanel } from "./QuestionPanel";
import { type DeveloperRequest, developerRequests } from "./queue";
import { ReplyPanel } from "./ReplyPanel";
import { ReviewRound } from "./ReviewRound";
import { SequenceBanner } from "./SequenceBanner";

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
  stint,
  replyId,
  text,
  onSuccess,
}: {
  stint: Stint;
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
      const response = await postReply(stint, { id: replyId, text });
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
  const [compactPlans, setCompactPlans] = useState<Set<string>>(() => new Set());
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const allRequests = developerRequests(item, workflows, state.attentionItems);
  const requests = allRequests.filter((request) => !answered.has(responseKey(request)));
  useEffect(() => {
    setCompactPlans((previous) => {
      const remaining = new Set(
        [...previous].filter((id) => allRequests.some((request) => request.id === id)),
      );
      return remaining.size === previous.size ? previous : remaining;
    });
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
  const acceptRef = useRef<(text: string) => void>();
  const active = item.activeStint;
  const running = activeStints(item).sort((a, b) => (a.ticket ?? 0) - (b.ticket ?? 0));
  const { selectStint } = state;
  useEffect(() => {
    const open = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      const request = requests.find((entry) => entry.id === id);
      if (!request) return;
      if ("stint" in request) selectStint(request.stint.id);
      setSelected(id);
    };
    window.addEventListener("stintwork:request", open);
    return () => window.removeEventListener("stintwork:request", open);
  }, [requests, selectStint]);
  const matches = (request: DeveloperRequest) =>
    !("stint" in request) || request.kind === "restart" || request.stint.id === active?.id;
  const selectedIndex = requests.findIndex(
    (request) => request.id === selected && matches(request),
  );
  const index = selectedIndex >= 0 ? selectedIndex : requests.findIndex(matches);
  const current = requests[index];
  const isPlan =
    current?.kind === "permission" && permissionPlanDetails(current.request.details) !== undefined;
  const replyVisible = current?.kind === "reply";
  useEffect(() => {
    if (!replyVisible) return;
    const focused = document.activeElement;
    if (
      !(focused instanceof HTMLElement) ||
      !focused.matches("input, textarea, select, [contenteditable]:not([contenteditable=false])")
    )
      document
        .querySelector<HTMLTextAreaElement>("[data-composer-reply]")
        ?.focus({ preventScroll: true });
  }, [replyVisible]);
  const advance = () => {
    setAnswered((previous) => new Set([...previous, responseKey(current)]));
    setSelected((id) => (id === current.id ? null : id));
  };
  const currentId = current?.id;
  const switched = useRef(false);
  function select(id: string) {
    const request = requests.find((entry) => entry.id === id);
    if (!request) return;
    if ("stint" in request) selectStint(request.stint.id);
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
  useEffect(() => {
    if (!selected?.startsWith("permission:")) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>("[data-permission-panel] [data-permission-primary]")
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);

  const permissions = active
    ? pendingStintPermissions(active).filter(
        (request) => permissionPlanDetails(request.details) === undefined,
      )
    : [];
  const previousPermissions = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(permissions.map((request) => request.requestId));
    const first = permissions[0];
    const button = document.querySelector<HTMLButtonElement>(
      "[data-permission-panel] [data-permission-primary]",
    );
    const composer = document.querySelector<HTMLTextAreaElement>("[data-composer-reply]");
    if (
      previousPermissions.current &&
      first &&
      !previousPermissions.current.has(first.requestId) &&
      first.binding !== "reconnecting" &&
      document.activeElement === document.body &&
      composer &&
      !composer.value &&
      button &&
      !Array.from(
        document.querySelectorAll(
          'dialog[open], [role="dialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])',
        ),
      ).some((overlay) => !overlay.contains(button))
    )
      button.focus({ preventScroll: true });
    previousPermissions.current = ids;
  });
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
      document.activeElement === document.body &&
      !composer.value &&
      (current?.kind === "permission" || current?.kind === "question")
    ) {
      (
        panel.current?.querySelector<HTMLElement>("[data-request-approve]:not(:disabled)") ??
        panel.current
      )?.focus({ preventScroll: true });
    }
  });
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const selector =
        event.code === "KeyA"
          ? "[data-permission-primary]"
          : event.code === "KeyD"
            ? "[data-permission-decline]"
            : undefined;
      if (!selector) return;
      const button = document.querySelector<HTMLButtonElement>(
        `[data-permission-panel] ${selector}:not(:disabled)`,
      );
      if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") {
        event.preventDefault();
        button.click();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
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
  const recovery =
    current?.kind === "recovery"
      ? current
      : requests.find((request) => request.kind === "recovery");
  const ship = requests.find((request) => request.kind === "ship");
  const starting = item.nextStart?.state === "ready" || item.nextStart?.state === "starting";
  const sequenceReply =
    current?.kind === "reply" && current.stint.ticket !== null && !!item.sequence;
  const inlineRequest =
    current &&
    (current.kind === "permission" ||
      current.kind === "question" ||
      current.kind === "memory-proposal" ||
      current.kind === "handoff-unresolved" ||
      current.kind === "resend");
  const ticketLabel = (stint: Stint) =>
    sourceLabel(t, stint.ticket, stint.id, !!item.github, !!stint.cause?.ticketResolution);
  const count = t.conversation.requestCount(index + 1, requests.length);
  const context = active
    ? `${agentName(active.agent, state.agents)} · ${t.review.visualRefresh07.stint}: ${active.id}`
    : undefined;
  const pager =
    requests.length > 1 ? (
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
      {active && active.ticket !== null && (
        <div
          className="flex min-w-0 shrink-0 items-center gap-2 py-1 text-xs text-muted-foreground"
          data-ticket-target
        >
          {running.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="xs" className="min-w-0 shrink">
                  <span className="truncate" title={ticketLabel(active)} data-truncate>
                    {ticketLabel(active)}
                  </span>
                  <ChevronDown aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start">
                {running.map((stint) => (
                  <DropdownMenuItem
                    key={stint.id}
                    aria-current={stint.id === active.id}
                    onSelect={() => {
                      selectStint(stint.id);
                      setSelected(null);
                    }}
                  >
                    <span className="whitespace-normal [overflow-wrap:anywhere]">
                      {ticketLabel(stint)}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="truncate" title={ticketLabel(active)} data-truncate>
              {ticketLabel(active)}
            </span>
          )}
          {index < 0 && requests.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => select(requests[0].id)}>
              {t.conversation.requests} ({requests.length})
            </Button>
          )}
        </div>
      )}
      <section
        ref={area}
        tabIndex={-1}
        data-request-id={currentId}
        data-request-section
        aria-label={t.conversation.requests}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&>[data-slot=composer-banner-attachment]:last-child]:mb-0"
      >
        <div className="mt-auto shrink-0 [&>[data-slot=composer-banner-attachment]:last-child]:mb-0">
          {!item.recoveryCleanupBlocked && item.reviewRound?.phase !== "waiting" && (
            <ReviewRound state={state} />
          )}
          {starting && !recovery && (!item.reviewRound || item.reviewRound.phase === "waiting") && (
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
              <SequenceBanner state={state} failedTicket={recovery.failedTicket} />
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
        {current?.kind === "conflict-merge" && (
          <div data-request-body>
            <ConflictMergeRequest state={state} pager={pager} />
          </div>
        )}
        {ship && (
          <div hidden={current !== ship} className="shrink-0" data-request-body>
            <ShipActions
              key={JSON.stringify([
                ship.id,
                state.mainBranch,
                item.pullRequest?.url,
                item.pullRequest?.headCommit,
                item.pullRequest?.base,
              ])}
              item={item}
              agents={state.agents}
              pager={current === ship ? pager : undefined}
              mainBranch={state.mainBranch}
              mainHead={state.mainHead}
              hasGithubRemote={state.hasGithubRemote}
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
            className={
              current === closeRequest && state.stage?.gate === "evidence"
                ? "flex min-h-0 flex-1 flex-col [&>[data-slot=composer-banner-attachment]]:mb-0"
                : "shrink-0 [&>[data-slot=composer-banner-attachment]]:mb-0"
            }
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
        {sequenceReply && active && (
          <SequenceBanner
            state={state}
            pager={pager}
            waitingStint={active}
            onAccept={(text) => acceptRef.current?.(text)}
          />
        )}
        {current?.kind === "permission" && active && !isPlan && (
          <section
            ref={panel}
            tabIndex={-1}
            aria-label={t.needsYou.yourAttention}
            data-request-body
            className="mb-2 flex min-h-0 w-full shrink flex-col rounded-xl border border-border bg-card p-3"
          >
            <PermissionPanel
              key={responseKey(current)}
              stintId={current.stint.id}
              request={current.request}
              agent={agentName(active.agent, state.agents)}
              pager={pager}
              worktree={current.stint.worktree.path}
              events={active.events}
            />
          </section>
        )}
        {inlineRequest && !sequenceReply && !(current?.kind === "permission" && !isPlan) && (
          <RequestAttachment
            {...(active
              ? {
                  className:
                    isPlan && !compactPlans.has(current.id)
                      ? "min-h-0 max-h-full flex-1 mb-0"
                      : current.kind === "question" || isPlan
                        ? "min-h-0 max-h-full shrink-0 mb-0"
                        : "min-h-min shrink-0 mb-0",
                }
              : {})}
          >
            <ComposerBanner.Root
              detached
              className={
                isPlan && !compactPlans.has(current.id)
                  ? "min-h-0 max-h-full flex-1"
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
                      stint={current.stint}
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
                        {current.handoff.ticket !== null &&
                          `${t.needsYou.ticket(current.handoff.ticket, !!item.github)} · `}
                        {t.conversation.closeStage.stintLabel(current.handoff.stintId)}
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
                {(current.kind === "permission" || current.kind === "question") && active && (
                  <div className="flex shrink-0 items-center justify-between gap-2 text-muted-foreground">
                    <p className="min-w-0 truncate" data-truncate title={context}>
                      {context}
                    </p>
                    {current.kind === "question" && pager}
                  </div>
                )}
                {current.kind === "question" && active && (
                  <QuestionPanel
                    key={current.id}
                    stintId={current.stint.id}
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
                      stintId={current.stint.id}
                      request={current.request}
                      onAnswered={advance}
                      expanded={!compactPlans.has(current.id)}
                      onToggleSize={() =>
                        setCompactPlans((previous) => {
                          const next = new Set(previous);
                          if (next.has(current.id)) next.delete(current.id);
                          else next.add(current.id);
                          return next;
                        })
                      }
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
                    {current.proposal.ticket !== null && (
                      <p className="[overflow-wrap:anywhere]">
                        {sourceLabel(
                          t,
                          current.proposal.ticket,
                          current.proposal.stintId,
                          !!item.github,
                        )}
                      </p>
                    )}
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
        {current?.kind === "reply" && active && !sequenceReply && (
          <ComposerBanner.Attachment>
            <ComposerBanner.Root density="spacious" variant="warning">
              <ReplyPanel
                state={state}
                stint={active}
                pager={pager}
                onApprove={closeRequest ? () => setSelected(closeRequest.id) : undefined}
              />
            </ComposerBanner.Root>
          </ComposerBanner.Attachment>
        )}
      </section>
      {active ? (
        <div className="shrink-0">
          <Composer
            acceptRef={acceptRef}
            key={JSON.stringify([active.id, active.recovery?.attempt?.id])}
            permissionRequest={current?.kind === "permission" && !isPlan ? current.request : null}
            stint={active}
            recoveryBlocked={item.recoveryCleanupBlocked}
            agent={agentName(active.agent, state.agents)}
            agents={state.agents}
            attention={replyVisible || (current?.kind === "close-stage" && !!active.waiting)}
            onOptimisticReply={(reply, rejected) => {
              if (current?.kind === "reply") {
                const id = current.id;
                setAnswered((previous) => {
                  const next = new Set(previous);
                  if (rejected) next.delete(id);
                  else next.add(id);
                  return next;
                });
              } else if (rejected) {
                setAnswered((previous) => {
                  const next = new Set(previous);
                  next.delete(`reply:${reply.stintId}`);
                  return next;
                });
              }
              onOptimisticReply?.(reply, rejected);
            }}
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
