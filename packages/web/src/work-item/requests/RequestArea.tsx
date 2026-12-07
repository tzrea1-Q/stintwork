// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ChatComposer.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerBannerStack.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { useEffect, useState } from "react";
import { agentName } from "../../agent-name";
import { useErrorText } from "../../i18n/language";
import { MemoryProposal } from "../../MemoryProposal";
import { Button } from "../../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { Composer } from "../Composer";
import { CloseStageCard } from "./CloseStageCard";
import type { DrawerState } from "../useDrawerState";
import { developerRequests } from "./queue";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";
import { stageName } from "../../i18n/workflow-names";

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
  return (
    <div className="flex min-h-0 flex-col">
      {current && (
        <section
          aria-label={t.conversation.requests}
          className={`flex min-h-0 flex-col rounded-t-xl border border-border bg-card text-foreground ${active ? "mx-4 -mb-2 pb-2" : ""}`}
        >
          {requests.length > 1 && (
            <div className="flex shrink-0 items-center justify-end gap-2 px-3 pt-2">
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
          )}
          <div data-request-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
            {current.kind === "question" && active && (
              <QuestionPanel
                key={current.id}
                stintId={active.id}
                request={current.request}
                onReady={setQuestionReady}
                onInput={setQuestionInput}
              />
            )}
            {current.kind === "permission" && active && current.request.kind === "switch_mode" && (
              <PlanCard
                key={current.id}
                stintId={active.id}
                request={current.request}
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
                openRequest={selected === current.id}
                onJump={jump}
              />
            )}
          </div>
        </section>
      )}
      {closeRequest && current?.kind !== "close-stage" && (
        <div className="mx-4 -mb-2 rounded-t-xl border border-border bg-card px-3 pb-2 text-foreground">
          <CloseStageCard state={state} onJump={jump} />
        </div>
      )}
      {active && (
        <Composer
          key={active.id}
          stint={active}
          recoveryBlocked={item.recoveryCleanupBlocked}
          agent={agentName(active.agent, state.agents)}
          agents={state.agents}
          projectPermissionLevel={state.projectPermissionLevel}
          onOptimisticReply={onOptimisticReply}
          question={
            current?.kind === "question"
              ? { form: `question-${active.id}`, ready: questionReady, input: questionInput }
              : undefined
          }
          attached={!!current}
        />
      )}
    </div>
  );
}
