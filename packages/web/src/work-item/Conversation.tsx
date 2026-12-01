// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/ChatView.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineFollow.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/timelineViewport.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  pendingStintPermissions,
  gateReadiness,
  stageUnresolvedHandoff,
  stageAgent,
  type Stint,
  type StintSummary,
  type MemoryProposalAttentionItem,
} from "@stintwork/core";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject, UIEvent } from "react";
import { agentName } from "../agent-name";
import { StageBriefPreview } from "../BriefPreview";
import { useGateAction } from "../GateView";
import { HandoffCard } from "../HandoffCard";
import { MemoryProposal } from "../MemoryProposal";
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
import { Checkbox } from "../ui/Checkbox";
import { Disclosure } from "../ui/Disclosure";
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

function SegmentProposal({ item }: { item: MemoryProposalAttentionItem }) {
  const [error, setError] = useErrorText();
  return (
    <div id={`proposal-${item.id}`} tabIndex={-1} className="mt-3 min-w-0">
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

function ConversationGate({ state }: { state: DrawerState }) {
  const { item, workflows, workflow, t } = state;
  const stage = workflow.stages.find((entry) => entry.id === item.stage);
  const gate = gateReadiness(item, workflows);
  const action = useGateAction(item, workflows);
  const unresolved = stage ? stageUnresolvedHandoff(item, stage.id) : undefined;
  const checkboxId = useId();
  const reasonId = useId();
  const [confirmed, setConfirmed] = useState("");
  const confirmationKey = `${stage?.id}:${unresolved}`;
  const checked = confirmed === confirmationKey;
  if (!stage || !gate.nextStage) return null;
  const name = stageName(workflow, stage, t);
  return (
    <section
      aria-label={t.stints.conversationGate(name)}
      className="my-3 rounded-2xl border border-border bg-card p-4 space-y-3"
    >
      <h3 className="font-semibold">{t.stints.conversationGate(name)}</h3>
      <ul className="space-y-2">
        {gate.conditions.map((condition) => (
          <li key={condition.id} className="rounded-xl border border-border p-3">
            <strong>{translateCoreText(condition.label, t)}</strong>
            {" · "}
            {condition.ready ? t.stints.ready : t.stints.blocked}
            {!condition.ready && <p>{translateCoreText(condition.action, t)}</p>}
            {!condition.ready &&
              condition.id === "memory" &&
              item.memoryProposals?.map((proposal) => (
                <Button
                  key={proposal.id}
                  onClick={() => {
                    const target = document.getElementById(`proposal-${proposal.id}`);
                    target?.scrollIntoView({ block: "center" });
                    target?.focus();
                  }}
                >
                  {t.stints.reviewProposal}
                </Button>
              ))}
          </li>
        ))}
      </ul>
      {!gate.ready && (
        <p id={reasonId} role="status">
          {translateCoreText(gate.reason, t)}
        </p>
      )}
      {unresolved && (
        <>
          <h4 className="font-semibold">{t.stints.unresolved}</h4>
          <Markdown>{unresolved}</Markdown>
          <label
            id={`${checkboxId}-label`}
            htmlFor={checkboxId}
            className="flex items-center gap-2"
          >
            <Checkbox
              id={checkboxId}
              checked={checked}
              onChange={(event) => setConfirmed(event.target.checked ? confirmationKey : "")}
            />
            {t.stints.confirmUnresolved}
          </label>
        </>
      )}
      <Button
        variant="primary"
        aria-describedby={
          !gate.ready ? reasonId : unresolved && !checked ? `${checkboxId}-label` : undefined
        }
        disabled={
          !gate.ready ||
          (!!unresolved && !checked) ||
          action.saving ||
          !!action.message ||
          action.refreshNeeded ||
          state.githubReadOnly ||
          (!!item.github && !item.github.reviewHead)
        }
        onClick={() => void action.act(stage.id, "approve", !!unresolved && checked)}
      >
        {t.stints.approve(name)}
      </Button>
      {action.confirmationDialog}
      {action.message && <p role="status">{action.message}</p>}
      {action.error && <p role="alert">{action.error}</p>}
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
        <Disclosure
          label={`${segmentLabel(stint, state)} · ${state.t.stints.statuses[stint.status]}`}
        >
          <time dateTime={stint.startedAt}>{fullTime(stint.startedAt, language)}</time>
          {stint.error && <p>{renderCoreText(stint.errorMessage, stint.error, state.t)}</p>}
        </Disclosure>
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
      {!active && <HandoffCard stint={stint} compact />}
      {state.item.memoryProposals
        ?.filter((proposal) => proposal.stintId === stint.id)
        .map((proposal) => (
          <SegmentProposal key={proposal.id} item={proposal} />
        ))}
      {last && !state.item.activeStint && stint.stage === state.item.stage && (
        <ConversationGate state={state} />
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
