// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  isPermissionLevel,
  type PermissionLevel,
  pendingStintPermissions,
  permissionPlanDetails,
  stageAgent,
  stintSettings,
} from "@stintwork/core";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { useErrorText } from "../../i18n/language";
import { stageName } from "../../i18n/workflow-names";
import { MemoryProposal } from "../../MemoryProposal";
import { ShipActions } from "../../ShipActions";
import { AgentIcon } from "../../ui/AgentIcon";
import { Button } from "../../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { Composer } from "../Composer";
import { ComposerBanner } from "../ComposerBanner";
import { PermissionMenu } from "../ModelPickerFooter";
import type { DrawerState } from "../useDrawerState";
import { CloseStageCard } from "./CloseStageCard";
import { NextStartBanner } from "./NextStartBanner";
import { PermissionPanel } from "./PermissionPanel";
import { PlanCard } from "./PlanCard";
import { QuestionPanel } from "./QuestionPanel";
import { developerRequests } from "./queue";
import { ReplyPanel } from "./ReplyPanel";
import { ReviewRound } from "./ReviewRound";
import { SequenceBanner } from "./SequenceBanner";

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
  const allRequests = developerRequests(item, workflows);
  const hasReplyPanel = allRequests.some((request) => request.kind === "reply");
  const requests = allRequests.filter((request) => !answered.has(request.id));
  useEffect(() => {
    setCompactPlans((previous) => {
      const remaining = new Set(
        [...previous].filter((id) => allRequests.some((request) => request.id === id)),
      );
      return remaining.size === previous.size ? previous : remaining;
    });
    setAnswered((previous) => {
      const remaining = new Set(
        [...previous].filter((id) => allRequests.some((request) => request.id === id)),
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
    const select = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      setSelected(id);
    };
    window.addEventListener("stintwork:request", select);
    return () => window.removeEventListener("stintwork:request", select);
  }, []);
  useEffect(() => {
    if (!selected?.startsWith("permission:")) return;
    const frame = requestAnimationFrame(() => {
      const button = document.querySelector<HTMLButtonElement>(
        "[data-permission-panel] [data-permission-primary]",
      );
      button?.scrollIntoView?.({ block: "nearest" });
      button?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  useEffect(() => {
    if (selected === `reply:${item.activeStint?.id}` && !hasReplyPanel) {
      document.querySelector<HTMLTextAreaElement>("[data-composer-reply]")?.focus();
    }
  }, [selected, item.activeStint?.id, hasReplyPanel]);
  const index = Math.max(
    0,
    requests.findIndex((request) => request.id === selected),
  );
  const current = requests[index];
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
    if (
      current &&
      requests.some(
        (request) =>
          request.id !== current.id &&
          (request.kind === "permission" || request.kind === "question"),
      )
    ) {
      setAnswered((previous) => new Set([...previous, current.id]));
      setSelected(null);
    }
  };
  const active = item.activeStint;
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
  const stacked =
    !!closeRequest &&
    (!item.reviewRound || item.reviewRound.phase === "waiting") &&
    !!current &&
    current.kind !== "close-stage";
  // When the close-stage card and a request share the area, keep the request's actions
  // in view next to the composer; the stage card scrolls away above it.
  const currentId = current?.id;
  useEffect(() => {
    if (stacked && currentId && area.current) area.current.scrollTop = area.current.scrollHeight;
  }, [stacked, currentId]);
  const isPlan =
    current?.kind === "permission" && permissionPlanDetails(current.request.details) !== undefined;
  const expandedPlan = !!isPlan && !compactPlans.has(current.id);
  const stackedPlan =
    stacked &&
    current?.kind === "permission" &&
    permissionPlanDetails(current.request.details) !== undefined;
  function jump(kind: "permission" | "question" | "reply" | "working") {
    const permission =
      kind === "permission" &&
      document.querySelector<HTMLElement>("[data-permission-panel] [data-permission-primary]");
    const target = requests.find((request) => request.kind === kind);
    if (permission) {
      permission.scrollIntoView?.({ block: "nearest" });
      permission.focus({ preventScroll: true });
    } else if (target) setSelected(target.id);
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
  const pager =
    requests.length > 1 ? (
      <span className="flex shrink-0 items-center justify-end">
        <span className="flex items-center gap-1">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="xs"
                  className="w-6 px-0"
                  variant="ghost"
                  aria-label={t.conversation.previousRequest}
                  disabled={index === 0}
                  onClick={() => setSelected(requests[index - 1].id)}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.conversation.previousRequest}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <span
            role="status"
            aria-live="polite"
            aria-label={t.conversation.requestCount(index + 1, requests.length)}
          >
            {t.conversation.requestCount(index + 1, requests.length)}
          </span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="xs"
                  className="w-6 px-0"
                  variant="ghost"
                  aria-label={t.conversation.nextRequest}
                  disabled={index === requests.length - 1}
                  onClick={() => setSelected(requests[index + 1].id)}
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.conversation.nextRequest}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </span>
      </span>
    ) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        ref={area}
        data-request-section
        aria-label={t.conversation.requests}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&:has(>div:first-child>*)]:min-h-16 [&:has(>[data-slot=composer-banner-attachment])]:min-h-16 [&>[data-slot=composer-banner-attachment]:last-child]:mb-0"
      >
        <div className="shrink-0 [&>[data-slot=composer-banner-attachment]:last-child]:mb-0">
          <SequenceBanner state={state} />
          {state.stage?.gate === "merge" && !item.merged && (
            <ShipActions item={item} workflows={workflows} onPausePolling={state.setShipPaused} />
          )}
          {item.reviewRound?.phase !== "waiting" && <ReviewRound state={state} />}
          {(item.sequence?.state !== "paused" || item.sequence.reason === "start-failed") &&
            item.reviewRound?.reason !== "checkpoint-moved" &&
            (!item.reviewRound || item.reviewRound.phase === "waiting") && (
              <NextStartBanner key={item.nextStart?.startId} state={state} />
            )}
          {closeRequest &&
            current?.kind !== "reply" &&
            (!item.reviewRound || item.reviewRound.phase === "waiting") && (
              <CloseStageCard
                key={closeRequest.id}
                state={state}
                onJump={jump}
                onSelect={() => setSelected(closeRequest.id)}
                openRequest={selected === closeRequest.id}
                pager={current?.kind === "close-stage" ? pager : undefined}
              />
            )}
        </div>
        {current && current.kind !== "close-stage" && current.kind !== "reply" && (
          <RequestAttachment
            {...(active
              ? {
                  className:
                    current.kind === "question" || isPlan
                      ? "min-h-0 max-h-full shrink-0 mb-0"
                      : "min-h-min shrink-0 mb-0",
                }
              : {})}
          >
            <ComposerBanner.Root
              detached
              className={
                expandedPlan
                  ? "min-h-0 max-h-full flex-1"
                  : stackedPlan
                    ? "min-h-0 max-h-[max(38dvh,9rem)]"
                    : "min-h-0 max-h-[max(40dvh,9rem)]"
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
                {(current.kind === "permission" || current.kind === "question") && active && (
                  <div className="flex shrink-0 items-center justify-between gap-2 text-muted-foreground">
                    <p>
                      {agentName(active.agent, state.agents)} · {t.review.visualRefresh07.stint}:{" "}
                      {active.id}
                    </p>
                    {current.kind === "question" && pager}
                  </div>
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
                      key={current.id}
                      stintId={active.id}
                      request={current.request}
                      expanded={expandedPlan}
                      onToggleSize={() =>
                        setCompactPlans((previous) => {
                          const next = new Set(previous);
                          if (next.has(current.id)) next.delete(current.id);
                          else next.add(current.id);
                          return next;
                        })
                      }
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
      {current?.kind === "reply" && active && (
        <ComposerBanner.Attachment>
          <ComposerBanner.Root density="spacious" variant="warning">
            <ReplyPanel
              state={state}
              stint={active}
              onApprove={() => closeRequest && setSelected(closeRequest.id)}
            />
          </ComposerBanner.Root>
        </ComposerBanner.Attachment>
      )}
      {active && permissions[0] && (
        <div className="mb-2 flex min-h-0 w-full shrink flex-col rounded-xl border border-border bg-card p-3">
          <PermissionPanel
            key={permissions[0].requestId}
            stintId={active.id}
            request={permissions[0]}
            agent={agentName(active.agent, state.agents)}
            count={permissions.length}
            worktree={item.worktreePath ?? undefined}
            events={active.events}
          />
        </div>
      )}
      {active ? (
        <div className="shrink-0">
          <Composer
            key={active.id}
            stint={active}
            recoveryBlocked={item.recoveryCleanupBlocked}
            agent={agentName(active.agent, state.agents)}
            agents={state.agents}
            attention={replyVisible}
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
