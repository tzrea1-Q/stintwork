// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { Fragment, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  pendingStintPermissions,
  permissionPlanDetails,
  stintSettings,
  isPermissionLevel,
  type PermissionLevel,
} from "@stintwork/core";
import { permissionSubject } from "../permission-subject";
import { ComposerBanner } from "../ComposerBanner";
import { requestKinds } from "../../attention-kinds";
import { agentName } from "../../agent-name";
import { useErrorText } from "../../i18n/language";
import { MemoryProposal } from "../../MemoryProposal";
import { Button } from "../../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { Composer } from "../Composer";
import { ModelPicker, PermissionMenu } from "../ModelPicker";
import { CloseStageCard } from "./CloseStageCard";
import { NextStartBanner } from "./NextStartBanner";
import { SequenceBanner } from "./SequenceBanner";
import { ReviewRound } from "./ReviewRound";
import type { DrawerState } from "../useDrawerState";
import { developerRequests } from "./queue";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";
import { stageName } from "../../i18n/workflow-names";
import { ShipActions } from "../../ShipActions";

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
  const agent = item.nextStart?.agent ?? item.stints.at(-1)?.agent ?? state.agents[0]?.id ?? "";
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
        <ModelPicker
          agents={state.agents}
          value={{ ...item.nextStart?.settings, agent, permissionLevel: level }}
          onChange={() => {}}
          disabled
        />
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
  const requests = developerRequests(item, workflows);
  const [selected, setSelected] = useState(() =>
    new URL(window.location.href).searchParams.get("request"),
  );
  const [error, setError] = useErrorText();
  const [permissionOffscreen, setPermissionOffscreen] = useState(false);
  const pendingPermission =
    item.activeStint &&
    pendingStintPermissions(item.activeStint).find(
      (request) => permissionPlanDetails(request.details) === undefined,
    );
  const pendingPermissionId = pendingPermission?.requestId;
  let permissionText: string | undefined;
  if (pendingPermission && permissionOffscreen && item.activeStint) {
    permissionText = `${t.conversation.waitingApproval} · ${permissionSubject(pendingPermission, undefined, item.activeStint.events).split("\n")[0]}`;
  }
  useEffect(() => {
    if (!pendingPermissionId || typeof IntersectionObserver === "undefined") {
      setPermissionOffscreen(false);
      return;
    }
    let observer: IntersectionObserver | undefined;
    const watch = () => {
      const row = document.querySelector<HTMLElement>("[data-permission-id]");
      if (!row || observer) return;
      observer = new IntersectionObserver(([entry]) =>
        setPermissionOffscreen(!entry.isIntersecting),
      );
      observer.observe(row);
    };
    watch();
    const changes = new MutationObserver(watch);
    changes.observe(document.body, { childList: true, subtree: true });
    return () => {
      changes.disconnect();
      observer?.disconnect();
    };
  }, [pendingPermissionId]);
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
  useEffect(() => {
    if (selected === `reply:${item.activeStint?.id}`) {
      document.querySelector<HTMLTextAreaElement>("[data-composer-reply]")?.focus();
    }
  }, [selected, item.activeStint?.id]);
  const index = Math.max(
    0,
    requests.findIndex((request) => request.id === selected),
  );
  const current = requests[index];
  const active = item.activeStint;
  const RequestAttachment = active ? ComposerBanner.Attachment : Fragment;
  const closeRequest = requests.find((request) => request.kind === "close-stage");
  function jump(kind: "permission" | "question" | "reply" | "working") {
    const permission =
      kind === "permission" && document.querySelector<HTMLElement>("[data-permission-id]");
    const target = requests.find((request) => request.kind === kind);
    if (permission) {
      permission.scrollIntoView?.({ block: "nearest" });
      permission
        .querySelector<HTMLButtonElement>("[data-permission-primary]")
        ?.focus({ preventScroll: true });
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
            {index + 1} / {requests.length}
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
        data-request-section
        aria-label={t.conversation.requests}
        className="flex min-h-0 max-h-(--composer-request-max-height) flex-col overflow-y-auto overscroll-contain [&>[data-slot=composer-banner-attachment]:last-child]:mb-0"
      >
        <SequenceBanner state={state} />
        {state.stage?.gate === "merge" && !item.merged && (
          <ShipActions item={item} workflows={workflows} onPausePolling={state.setShipPaused} />
        )}
        {item.reviewRound?.phase !== "waiting" && <ReviewRound state={state} />}
        {item.sequence?.state !== "paused" &&
          item.reviewRound?.reason !== "checkpoint-moved" &&
          (!item.reviewRound || item.reviewRound.phase === "waiting") && (
            <NextStartBanner key={item.nextStart?.startId} state={state} />
          )}
        {closeRequest && (!item.reviewRound || item.reviewRound.phase === "waiting") && (
          <CloseStageCard
            key={closeRequest.id}
            state={state}
            onJump={jump}
            openRequest={selected === closeRequest.id}
            pager={current?.kind === "close-stage" ? pager : undefined}
          />
        )}
        {current && current.kind !== "close-stage" && (
          <RequestAttachment>
            <ComposerBanner.Root
              detached={!active}
              density="spacious"
              variant={
                current.kind === "memory-proposal" || current.kind === "permission"
                  ? "warning"
                  : "default"
              }
            >
              <div data-request-body className="flex min-h-min flex-1 flex-col">
                {current.kind === "question" && active && (
                  <QuestionPanel
                    key={current.id}
                    stintId={active.id}
                    request={current.request}
                    pager={pager}
                    onReady={setQuestionReady}
                    onInput={setQuestionInput}
                  />
                )}
                {current.kind === "permission" &&
                  active &&
                  permissionPlanDetails(current.request.details) !== undefined && (
                    <PlanCard
                      key={current.id}
                      stintId={active.id}
                      request={current.request}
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
              </div>
            </ComposerBanner.Root>
          </RequestAttachment>
        )}
        {active && pendingPermission && permissionOffscreen && (
          <ComposerBanner.Attachment>
            <ComposerBanner.Root variant="warning">
              <ComposerBanner.Row>
                <ComposerBanner.Icon>
                  <requestKinds.permission.icon />
                </ComposerBanner.Icon>
                <ComposerBanner.Content>
                  <span className="truncate" data-truncate title={permissionText}>
                    {permissionText}
                  </span>
                </ComposerBanner.Content>
                <ComposerBanner.Actions>
                  <Button size="xs" variant="ghost" onClick={() => jump("permission")}>
                    {t.conversation.approvalShow}
                  </Button>
                </ComposerBanner.Actions>
              </ComposerBanner.Row>
            </ComposerBanner.Root>
          </ComposerBanner.Attachment>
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
