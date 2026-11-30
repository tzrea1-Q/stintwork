// SPDX-License-Identifier: Apache-2.0

import {
  pendingStintPermissions,
  stageAgent,
  type Stint,
  type StintSummary,
  type MemoryProposalAttentionItem,
} from "@stintwork/core";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { agentName } from "../agent-name";
import { StageBriefPreview } from "../BriefPreview";
import { HandoffCard } from "../HandoffCard";
import { MemoryProposal } from "../MemoryProposal";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "../i18n/language";
import { stageName } from "../i18n/workflow-names";
import { StintStream } from "../StintStream";
import { StopStint } from "../StopStint";
import { fullTime } from "../time";
import { Badge } from "../ui/Badge";
import { InspectionPanel } from "./InspectionPanel";
import type { DrawerState } from "./useDrawerState";

function SegmentProposal({ item }: { item: MemoryProposalAttentionItem }) {
  const [error, setError] = useErrorText();
  return (
    <div className="mt-3 min-w-0">
      <MemoryProposal item={item} onError={setError} showDetails={false} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function conversationSegments(stints: StintSummary[], active: Stint | null) {
  const byId = new Map(stints.map((stint) => [stint.id, stint]));
  if (active) byId.set(active.id, active);
  return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function segmentLabel(stint: StintSummary, state: DrawerState) {
  const stage = state.workflow.stages.find((entry) => entry.id === stint.stage);
  return [
    stage ? stageName(state.workflow, stage, state.t) : stint.stage,
    agentName(stint.agent, state.agents),
    stint.ticket === null ? null : state.t.stints.briefTicket(stint.ticket, !!state.item.github),
  ]
    .filter(Boolean)
    .join(" · ");
}

function Segment({ stint, state }: { stint: StintSummary; state: DrawerState }) {
  const { language } = useLanguage();
  const active = state.item.activeStint?.id === stint.id ? state.item.activeStint : null;
  const [replay, setReplay] = useState<Stint | null>(null);
  const [error, setError] = useErrorText();
  useEffect(() => {
    if (active) return;
    const controller = new AbortController();
    setReplay(null);
    setError("");
    void (async () => {
      try {
        const response = await fetch(`/api/stints/${encodeURIComponent(stint.id)}`, {
          signal: controller.signal,
        });
        const body = await readResponseJson(response);
        if (!response.ok) throw new CoreTextError(body, state.t.stints.readHistoryFailed);
        if (stint.status !== "running" && body.stint.status === "running")
          throw new Error(state.t.stints.staleHistory);
        if (!controller.signal.aborted) setReplay(body.stint);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause : state.t.stints.readHistoryFailed);
      }
    })();
    return () => controller.abort();
  }, [
    active,
    stint.id,
    stint.status,
    setError,
    state.t.stints.readHistoryFailed,
    state.t.stints.staleHistory,
  ]);
  const recorded = active ?? replay;
  return (
    <li className="min-w-0 border-t border-border py-5">
      <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2 border-b border-border pb-2 text-sm">
        <h3 className="font-semibold">{segmentLabel(stint, state)}</h3>
        <Badge
          variant={
            stint.status === "finished"
              ? "success"
              : stint.status === "failed" || stint.status === "preparation-failed"
                ? "danger"
                : active && (active.waiting || pendingStintPermissions(active).length > 0)
                  ? "warning"
                  : stint.status === "running"
                    ? "accent"
                    : "secondary"
          }
        >
          {active && pendingStintPermissions(active).length
            ? state.t.conversation.permissionPending
            : active?.finishing
              ? state.t.conversation.collectingHandoff
              : active?.waiting
                ? state.t.conversation.waiting
                : state.t.stints.statuses[stint.status]}
        </Badge>
        <time className="text-xs text-muted-foreground" dateTime={stint.startedAt}>
          {fullTime(stint.startedAt, language)}
        </time>
      </div>
      {active && <StopStint stintId={active.id} recovering={!!active.recovery?.state} />}
      {recorded && (
        <StintStream
          stint={recorded}
          replay={!active}
          conversation
          profile={state.agents.find((agent) => agent.id === stint.agent)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {!active && <HandoffCard stint={stint} />}
      {state.item.memoryProposals
        ?.filter((proposal) => proposal.stintId === stint.id)
        .map((proposal) => (
          <SegmentProposal key={proposal.id} item={proposal} />
        ))}
      {/* Gate slot: ticket 08. */}
    </li>
  );
}

export function Conversation({
  state,
  docked,
  inspectionOpen,
  setInspectionOpen,
  inspectionButton,
}: {
  state: DrawerState;
  docked: boolean;
  inspectionOpen: boolean;
  setInspectionOpen: (open: boolean) => void;
  inspectionButton: RefObject<HTMLButtonElement>;
}) {
  const { item, t } = state;
  const segments = conversationSegments(item.stints, item.activeStint);
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <section
        aria-label={t.conversation.title}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 sm:px-7"
      >
        <div
          className={`mx-auto w-full max-w-4xl ${segments.length ? "" : "flex min-h-full flex-1 flex-col items-center justify-center text-center"}`}
        >
          <h2 className="sr-only">{t.conversation.title}</h2>
          {segments.length ? (
            <ol>
              {segments.map((stint) => (
                <Segment key={stint.id} stint={stint} state={state} />
              ))}
            </ol>
          ) : (
            <div className="space-y-3 py-8 text-muted-foreground [&_.brief-action]:justify-center">
              <p>{t.stints.noStints}</p>
              {state.showStageAction && state.stage && !item.activeStint && (
                <>
                  <p>
                    {t.conversation.startHint(
                      stageName(state.workflow, state.stage, t),
                      agentName(
                        stageAgent(item, state.stage.id, state.agents, state.workflows),
                        state.agents,
                      ),
                    )}
                  </p>
                  <StageBriefPreview
                    conversational
                    item={item}
                    workflows={state.workflows}
                    githubReadOnly={state.githubReadOnly}
                  />
                </>
              )}
            </div>
          )}
        </div>
      </section>
      {/* Composer slot: ticket 02. The existing footer supplies the brief and actions. */}
      <InspectionPanel
        state={state}
        docked={docked}
        open={inspectionOpen}
        onOpenChange={setInspectionOpen}
        trigger={inspectionButton}
      />
    </div>
  );
}
