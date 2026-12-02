// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { useEffect, useState } from "react";
import { agentName } from "../../agent-name";
import { useErrorText } from "../../i18n/language";
import { MemoryProposal } from "../../MemoryProposal";
import { PermissionAnswer } from "../../PermissionAnswer";
import { Button } from "../../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { Composer } from "../Composer";
import { CloseStageCard } from "./CloseStageCard";
import type { DrawerState } from "../useDrawerState";
import { developerRequests } from "./queue";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";

export function RequestArea({
  state,
  hasProgress = false,
}: {
  state: DrawerState;
  hasProgress?: boolean;
}) {
  const { item, workflows, t } = state;
  const requests = developerRequests(item, workflows, [], hasProgress);
  const [selected, setSelected] = useState(() =>
    new URL(window.location.href).searchParams.get("request"),
  );
  const [error, setError] = useErrorText();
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
  const active = item.activeStint;
  const composer = active && (
    <Composer
      key={active.id}
      stint={active}
      agent={agentName(active.agent, state.agents)}
      mode="reply"
    />
  );
  if (!current) return composer;
  return (
    <section
      aria-label={t.conversation.requests}
      className="flex min-h-0 flex-col rounded-xl border border-border bg-card text-foreground"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <strong>{t.conversation.requests}</strong>
        <div className="flex items-center gap-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  aria-label={t.conversation.previousRequest}
                  disabled={index === 0}
                  onClick={() => setSelected(requests[index - 1].id)}
                >
                  ‹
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
                  size="sm"
                  aria-label={t.conversation.nextRequest}
                  disabled={index === requests.length - 1}
                  onClick={() => setSelected(requests[index + 1].id)}
                >
                  ›
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.conversation.nextRequest}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>
      <div data-request-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
        {current.kind === "question" && active && (
          <QuestionPanel key={current.id} stintId={active.id} request={current.request} />
        )}
        {current.kind === "permission" && active && current.request.kind === "switch_mode" && (
          <PlanCard key={current.id} stintId={active.id} request={current.request} />
        )}
        {current.kind === "permission" && active && current.request.kind !== "switch_mode" && (
          <>
            <p className="font-semibold">{current.request.title ?? current.request.toolCallId}</p>
            <PermissionAnswer
              composer
              stintId={active.id}
              request={current.request}
              profile={state.activeProfile}
              showContext={false}
            />
          </>
        )}
        {current.kind === "reply" && (
          <>
            <p>{t.conversation.waitingReply}</p>
            <p className="line-clamp-3 whitespace-pre-wrap">{current.excerpt}</p>
            {current.rowId && (
              <Button
                size="sm"
                onClick={() => {
                  const row = document.getElementById(`message-${active?.id}-${current.rowId}`);
                  row?.scrollIntoView({ block: "center" });
                  row?.focus();
                }}
              >
                {t.conversation.showInConversation}
              </Button>
            )}
            {composer}
          </>
        )}
        {current.kind === "memory-proposal" && (
          <>
            <h4 tabIndex={-1} className="break-all pt-3 font-mono font-semibold">
              {current.proposal.path}
            </h4>
            <MemoryProposal
              key={current.proposal.id}
              item={current.proposal}
              onError={setError}
              variant="inline"
              showDetails={false}
              collapsibleDiff
              requestPanel
            />
            {error && <p role="alert">{error}</p>}
          </>
        )}
        {current.kind === "close-stage" && (
          <CloseStageCard
            key={current.id}
            state={state}
            onJump={(kind) => {
              const target = requests.find((request) => request.kind === kind);
              if (target) setSelected(target.id);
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
            }}
          />
        )}
      </div>
    </section>
  );
}
