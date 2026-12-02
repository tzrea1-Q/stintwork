// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/ChatView.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineFollow.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/timelineViewport.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  pendingStintPermissions,
  pendingStintQuestions,
  gateReadiness,
  stageUnresolvedHandoff,
  stageAgent,
  type Stint,
  type StintSummary,
} from "@stintwork/core";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject, UIEvent } from "react";
import { agentName } from "../agent-name";
import { StageBriefPreview } from "../BriefPreview";
import { useGateAction } from "../GateView";
import { HandoffCard } from "../HandoffCard";
import {
  CoreTextError,
  readResponseJson,
  renderCoreText,
  translateCoreText,
  useErrorText,
  useLanguage,
} from "../i18n/language";
import { stageName } from "../i18n/workflow-names";
import { StintStream } from "../StintStream";
import { StopStint } from "../StopStint";
import { fullTime } from "../time";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { AnimatedDisclosure } from "./timeline/AnimatedDisclosure";
import {
  followAfterDisclosureScroll,
  followAfterScroll,
  resolveDisclosureScrollTop,
  resolveTimelineIsAtEnd,
} from "./timeline/rows";
import { Markdown } from "../ui/Markdown";
import { shortHash } from "../short-id";
import { InspectionPanel } from "./InspectionPanel";
import type { DrawerState } from "./useDrawerState";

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

export function ConversationGate({
  state,
  onReviewProposals,
}: {
  state: DrawerState;
  onReviewProposals: () => void;
}) {
  const { item, workflows, workflow, t } = state;
  const stage = workflow.stages.find((entry) => entry.id === item.stage);
  const gate = gateReadiness(item, workflows);
  const action = useGateAction(item, workflows);
  const unresolved = stage ? stageUnresolvedHandoff(item, stage.id) : undefined;
  const reasonId = useId();
  if (!stage || !gate.nextStage) return null;
  const name = stageName(workflow, stage, t);
  const proposalCount = item.memoryProposals?.length ?? 0;
  const memoryPending = proposalCount > 0 && !item.memoryProposalError;
  const hints = gate.conditions
    .filter((condition) => !condition.ready)
    .map((condition) => translateCoreText(condition.action, t));
  const reason = translateCoreText(gate.reason, t);
  const separateReason = !gate.ready && !hints.includes(reason);
  return (
    <section aria-label={t.stints.conversationGate(name)} className="space-y-3 pt-3">
      <h3 className="font-semibold">{t.stints.conversationGate(name)}</h3>
      <ul id={!separateReason ? reasonId : undefined} className="divide-y divide-border">
        {gate.conditions.map((condition) => (
          <li key={condition.id} className="py-2">
            <strong>
              {condition.id === "memory" && memoryPending
                ? t.conversation.memoryPending(proposalCount)
                : translateCoreText(condition.label, t)}
            </strong>
            {" · "}
            {condition.ready ? t.stints.ready : t.stints.blocked}
            {!condition.ready && (
              <p>
                {condition.id === "memory" && !item.memoryProposalError
                  ? t.conversation.decideMemoryHere
                  : translateCoreText(condition.action, t)}
              </p>
            )}
            {condition.id === "memory" && memoryPending && (
              <Button size="sm" onClick={onReviewProposals}>
                {t.conversation.reviewMemoryHere}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {separateReason && (
        <p id={reasonId} role="status">
          {reason}
        </p>
      )}
      {unresolved && (
        <>
          <h4 className="font-semibold">{t.stints.unresolved}</h4>
          <Markdown>{unresolved}</Markdown>
        </>
      )}
      <div
        data-request-actions
        className="sticky bottom-0 z-10 border-t border-border bg-card py-2"
      >
        <Button
          variant="primary"
          aria-describedby={!gate.ready ? reasonId : undefined}
          disabled={
            !gate.ready ||
            action.saving ||
            !!action.message ||
            action.refreshNeeded ||
            state.githubReadOnly ||
            (!!item.github && !item.github.reviewHead)
          }
          onClick={() => void action.act(stage.id, "approve")}
        >
          {t.stints.approve(name)}
        </Button>
        {action.message && <p role="status">{action.message}</p>}
        {action.error && <p role="alert">{action.error}</p>}
      </div>
      {action.confirmationDialog}
    </section>
  );
}

function Segment({
  stint,
  state,
  last,
}: {
  stint: StintSummary;
  state: DrawerState;
  last: boolean;
}) {
  const { language } = useLanguage();
  const active = state.item.activeStint?.id === stint.id ? state.item.activeStint : null;
  const [replay, setReplay] = useState<Stint | null>(null);
  const [error, setError] = useErrorText();
  useEffect(() => {
    if (active || stint.status === "preparation-failed") return;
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
  if (stint.status === "preparation-failed")
    return (
      <li className="min-w-0 border-t border-border py-2 text-muted-foreground">
        <AnimatedDisclosure
          label={`${segmentLabel(stint, state)} · ${state.t.stints.statuses[stint.status]}`}
        >
          <time dateTime={stint.startedAt}>{fullTime(stint.startedAt, language)}</time>
          {stint.error && <p>{renderCoreText(stint.errorMessage, stint.error, state.t)}</p>}
        </AnimatedDisclosure>
      </li>
    );
  return (
    <li className="min-w-0 border-t border-border py-5">
      <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2 border-b border-border pb-2 text-sm">
        <h3 className="font-semibold">{segmentLabel(stint, state)}</h3>
        <Badge
          variant={
            stint.status === "finished"
              ? "success"
              : stint.status === "failed"
                ? "danger"
                : active &&
                    (active.waiting ||
                      pendingStintPermissions(active).length > 0 ||
                      pendingStintQuestions(active).length > 0)
                  ? "warning"
                  : stint.status === "running"
                    ? "accent"
                    : "secondary"
          }
        >
          {active && pendingStintPermissions(active).length
            ? state.t.conversation.permissionPending
            : active && pendingStintQuestions(active).length
              ? state.t.conversation.inputRequested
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
      {!active && <HandoffCard stint={stint} compact />}
      {state.item.reviewDecisions
        ?.filter(
          (decision) =>
            decision.kind === "memory-proposal" &&
            (decision.status === "accepted" || decision.status === "rejected"),
        )
        .map((decision) => {
          try {
            const identity: unknown = JSON.parse(decision.id.slice("memory-proposal:".length));
            if (!Array.isArray(identity)) return null;
            const [stintId, path] = identity;
            return stintId === stint.id && typeof path === "string" ? (
              <p key={decision.id} className="py-2 text-sm text-muted-foreground">
                {decision.status === "accepted"
                  ? state.t.conversation.acceptedMemory
                  : state.t.conversation.rejectedMemory}{" "}
                {path}
              </p>
            ) : null;
          } catch {
            return null;
          }
        })}
      {state.item.memoryProposals
        ?.filter((proposal) => proposal.stintId === stint.id)
        .map((proposal) => (
          <p key={proposal.id} className="py-2 text-sm text-muted-foreground">
            {proposal.path} · {state.t.conversation.waitingBelow}
          </p>
        ))}

      {last &&
        !state.item.activeStint &&
        stint.stage === state.item.stage &&
        stint.status === "finished" &&
        state.gate.nextStage && (
          <p className="py-2 text-sm text-muted-foreground">
            {state.t.stints.conversationGate(
              state.stage ? stageName(state.workflow, state.stage, state.t) : stint.stage,
            )}{" "}
            · {state.t.conversation.waitingBelow}
          </p>
        )}
      {last &&
        (() => {
          const approval = state.item.stages[stint.stage]?.approved;
          const stage = state.workflow.stages.find((entry) => entry.id === stint.stage);
          if (
            !stage ||
            !approval ||
            typeof approval !== "object" ||
            !("by" in approval) ||
            !("at" in approval) ||
            !("commit" in approval) ||
            typeof approval.by !== "string" ||
            typeof approval.at !== "string" ||
            typeof approval.commit !== "string"
          )
            return null;
          return (
            <div className="my-4 border-t border-border pt-3 text-sm text-muted-foreground">
              {state.t.stints.approvalDivider(
                stageName(state.workflow, stage, state.t),
                approval.by,
                fullTime(approval.at, language),
                shortHash(approval.commit),
              )}
              {"unresolvedConfirmed" in approval && approval.unresolvedConfirmed === true
                ? ` · ${state.t.stints.unresolvedConfirmed}`
                : ""}
            </div>
          );
        })()}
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
  const viewport = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const scrollbarNavigation = useRef(false);
  const disclosureSuspended = useRef(false);
  const navigatingToEnd = useRef<number | null>(null);
  const disclosureAnchor = useRef<{ summary: HTMLElement; offset: number } | null>(null);
  const touchY = useRef<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A different work item starts at its latest row.
  useLayoutEffect(() => {
    following.current = true;
    disclosureSuspended.current = false;
    navigatingToEnd.current = null;
    disclosureAnchor.current = null;
    setAtEnd(true);
    const element = viewport.current;
    const body = content.current;
    if (!element || !body) return;
    body.style.paddingBottom = "";
    const follow = () => {
      if (following.current) {
        element.scrollTop = element.scrollHeight;
        setAtEnd(true);
      } else if (disclosureAnchor.current && element.contains(disclosureAnchor.current.summary)) {
        const { summary, offset } = disclosureAnchor.current;
        const target = resolveDisclosureScrollTop(
          element.scrollTop,
          summary.getBoundingClientRect().top - element.getBoundingClientRect().top,
          offset,
        );
        const extra = target - Math.max(0, element.scrollHeight - element.clientHeight);
        if (extra > 0.5)
          body.style.paddingBottom = `${(Number.parseFloat(getComputedStyle(body).paddingBottom) || 0) + extra}px`;
        element.scrollTop = target;
      }
    };
    follow();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(follow);
    observer.observe(body);
    observer.observe(element);
    return () => {
      observer.disconnect();
      body.style.paddingBottom = "";
    };
  }, [item.slug]);
  useLayoutEffect(() => {
    if (following.current && viewport.current)
      viewport.current.scrollTop = viewport.current.scrollHeight;
  });
  useEffect(() => {
    const release = () => {
      scrollbarNavigation.current = false;
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);
  const onScroll = (event: UIEvent<HTMLElement>) => {
    const element = viewport.current;
    if (!element) return;
    const reachedEnd = resolveTimelineIsAtEnd(
      element.scrollHeight,
      element.scrollTop,
      element.clientHeight,
    );
    if (disclosureSuspended.current) {
      if (
        scrollbarNavigation.current &&
        navigatingToEnd.current !== null &&
        element.scrollTop < navigatingToEnd.current
      )
        navigatingToEnd.current = element.scrollTop;
      const resumed = followAfterDisclosureScroll(
        reachedEnd,
        (navigatingToEnd.current !== null && element.scrollTop > navigatingToEnd.current) ||
          !event.isTrusted,
      );
      if (resumed) {
        following.current = true;
        disclosureSuspended.current = false;
        navigatingToEnd.current = null;
        disclosureAnchor.current = null;
        if (content.current) content.current.style.paddingBottom = "";
        element.scrollTop = element.scrollHeight;
      }
      setAtEnd(resumed);
      return;
    }
    following.current = followAfterScroll(
      following.current,
      reachedEnd,
      scrollbarNavigation.current || !event.isTrusted,
    );
    setAtEnd(following.current);
  };
  const releaseFollowing = () => {
    following.current = false;
    setAtEnd(false);
  };
  const captureDisclosure = (target: EventTarget | null) => {
    const element = viewport.current;
    const summary = target instanceof Element ? target.closest("summary") : null;
    if (!(summary instanceof HTMLElement) || !element?.contains(summary)) return;
    disclosureAnchor.current = {
      summary,
      offset: summary.getBoundingClientRect().top - element.getBoundingClientRect().top,
    };
    disclosureSuspended.current = true;
    navigatingToEnd.current = null;
    releaseFollowing();
  };
  const nestedCanScroll = (
    target: EventTarget | null,
    container: HTMLElement,
    direction: "up" | "down",
  ) => {
    let node = target instanceof HTMLElement ? target : null;
    while (node && node !== container) {
      if (
        node.scrollHeight > node.clientHeight &&
        (direction === "up"
          ? node.scrollTop > 0
          : node.scrollTop < node.scrollHeight - node.clientHeight) &&
        /^(auto|scroll)$/.test(getComputedStyle(node).overflowY)
      )
        return true;
      node = node.parentElement;
    }
    return false;
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <section
          ref={viewport}
          onScroll={onScroll}
          onClickCapture={(event) => captureDisclosure(event.target)}
          onWheel={(event) => {
            const element = event.currentTarget;
            const direction = event.deltaY < 0 ? "up" : "down";
            if (
              event.ctrlKey ||
              event.deltaY === 0 ||
              nestedCanScroll(event.target, element, direction)
            )
              return;
            disclosureAnchor.current = null;
            navigatingToEnd.current =
              direction === "down" &&
              element.scrollTop < element.scrollHeight - element.clientHeight
                ? element.scrollTop
                : null;
            if (direction === "up" && element.scrollTop > 0) releaseFollowing();
          }}
          onPointerDown={(event) => {
            const element = event.currentTarget;
            if (
              event.target === element &&
              element.getBoundingClientRect().right - event.clientX <=
                Math.max(16, element.offsetWidth - element.clientWidth)
            ) {
              scrollbarNavigation.current = true;
              navigatingToEnd.current = element.scrollTop;
              disclosureAnchor.current = null;
              if (element.scrollTop > 0) releaseFollowing();
            }
          }}
          onTouchStart={(event) => {
            touchY.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(event) => {
            const next = event.touches[0]?.clientY;
            if (next !== undefined && touchY.current !== null && next !== touchY.current) {
              const element = event.currentTarget;
              const direction = next > touchY.current ? "up" : "down";
              if (!nestedCanScroll(event.target, element, direction)) {
                disclosureAnchor.current = null;
                navigatingToEnd.current =
                  direction === "down" &&
                  element.scrollTop < element.scrollHeight - element.clientHeight
                    ? element.scrollTop
                    : null;
                if (direction === "up" && element.scrollTop > 0) releaseFollowing();
              }
            }
            touchY.current = next ?? null;
          }}
          onKeyDownCapture={(event) => {
            if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
              captureDisclosure(event.target);
              if (event.target instanceof Element && event.target.closest("summary")) return;
            }
            const element = event.currentTarget;
            const editable =
              event.target instanceof HTMLElement &&
              event.target.closest("input, textarea, select, [contenteditable='true']");
            const spaceScroll =
              event.key === " " &&
              !(
                event.target instanceof Element &&
                event.target.closest("button, a, [role='button']")
              );
            if (
              !editable &&
              (["ArrowDown", "PageDown", "End"].includes(event.key) ||
                (spaceScroll && !event.shiftKey)) &&
              !nestedCanScroll(event.target, element, "down")
            ) {
              disclosureAnchor.current = null;
              navigatingToEnd.current =
                element.scrollTop < element.scrollHeight - element.clientHeight
                  ? element.scrollTop
                  : null;
            }
            if (
              (["ArrowUp", "PageUp", "Home"].includes(event.key) ||
                (spaceScroll && event.shiftKey)) &&
              element.scrollTop > 0 &&
              !editable &&
              !nestedCanScroll(event.target, element, "up")
            ) {
              disclosureAnchor.current = null;
              navigatingToEnd.current = null;
              releaseFollowing();
            }
          }}
          aria-label={t.conversation.title}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 sm:px-7"
        >
          <div
            ref={content}
            className={`mx-auto w-full max-w-4xl shrink-0 ${segments.length ? "" : "flex min-h-full flex-1 flex-col items-center justify-center text-center"}`}
          >
            <h2 className="sr-only">{t.conversation.title}</h2>
            {segments.length ? (
              <ol>
                {segments.map((stint, index) => (
                  <Segment
                    key={stint.id}
                    stint={stint}
                    state={state}
                    last={!segments.slice(index + 1).some((later) => later.stage === stint.stage)}
                  />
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
        {!atEnd && (
          <Button
            className="absolute bottom-4 right-6"
            onClick={() => {
              following.current = true;
              disclosureSuspended.current = false;
              navigatingToEnd.current = null;
              disclosureAnchor.current = null;
              if (content.current) content.current.style.paddingBottom = "";
              setAtEnd(true);
              if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
            }}
          >
            {t.timeline.latest}
          </Button>
        )}
      </div>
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
