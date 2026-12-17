// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/ChatView.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineFollow.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/timelineViewport.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineSystemDivider.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineUserMessageRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  evidenceStale,
  pendingStintPermissions,
  pendingStintQuestions,
  type Stint,
  type StintSummary,
} from "@stintwork/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject, UIEvent } from "react";
import { Shield } from "lucide-react";
import { agentName } from "../agent-name";
import { StageBriefPreview } from "../BriefPreview";
import { HandoffCard } from "../HandoffCard";
import { FindingCard, FindingsRail, reviewFindings } from "../ReviewFindings";
import {
  CoreTextError,
  readResponseJson,
  renderCoreText,
  useErrorText,
  useLanguage,
} from "../i18n/language";
import { stageName } from "../i18n/workflow-names";
import { StintStream } from "../StintStream";
import { fullTime } from "../time";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { CodeBlock } from "../ui/CodeBlock";
import { AnimatedDisclosure } from "./timeline/AnimatedDisclosure";
import {
  deriveTimelineRows,
  followAfterDisclosureScroll,
  followAfterScroll,
  resolveDisclosureScrollTop,
  resolveTimelineIsAtEnd,
  stageVisits,
} from "./timeline/rows";
import { formatDuration } from "./timeline/duration";
import { InspectionPanel } from "./InspectionPanel";
import type { DrawerState } from "./useDrawerState";
import { nextStartPreventsManualStart } from "./next-start";

export function conversationSegments(stints: StintSummary[], active: Stint | null) {
  const byId = new Map(stints.map((stint) => [stint.id, stint]));
  if (active) byId.set(active.id, active);
  return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function segmentLabel(stint: StintSummary & { cause?: Stint["cause"] }, state: DrawerState) {
  const stage = state.workflow.stages.find((entry) => entry.id === stint.stage);
  return [
    stint.cause?.automaticFix
      ? state.t.conversation.nextStart.automaticFix
      : stint.cause?.reReview
        ? state.t.conversation.nextStart.reReview
        : stint.kind === "fix"
          ? state.t.conversation.nextStart.fix
          : null,
    stage ? stageName(state.workflow, stage, state.t) : stint.stage,
    agentName(stint.agent, state.agents),
    stint.ticket === null ? null : state.t.stints.briefTicket(stint.ticket, !!state.item.github),
    stint.cause?.automaticFix
      ? state.t.conversation.nextStart.findingCount(stint.findingIds?.length ?? 0)
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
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
  const [error, setError] = useErrorText({
    read: state.t.stints.readHistoryFailed,
    stale: state.t.stints.staleHistory,
  });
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
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(body.reasonMessage ? new CoreTextError(body, body.reason) : { key: "read" });
          return;
        }
        if (stint.status !== "running" && body.stint.status === "running")
          setError({ key: "stale" });
        else setReplay(body.stint);
      } catch {
        if (!controller.signal.aborted) setError({ key: "read" });
      }
    })();
    return () => controller.abort();
  }, [active, stint.id, stint.status, setError]);
  const recorded = active ?? replay;
  const report =
    stint.kind !== "fix" && stint.findings
      ? reviewFindings([stint], state.item.reviewDecisions, state.item, state.reviewStageId)
      : null;
  let handoff = "";
  let findings = "";
  for (const event of recorded?.events ?? []) {
    if (event.type !== "message") continue;
    if (event.collection === "handoff") handoff += event.text;
    if (event.collection === "findings") findings += event.text;
  }
  // An interrupted request can leave only a partial reply and an error.
  if (findings && report?.reports[0]) report.reports[0].rawReply ??= findings;
  const cause = recorded?.cause;
  const label = segmentLabel({ ...stint, cause }, state);
  const causeStage = cause && state.workflow.stages.find((entry) => entry.id === cause.stage);
  const preparation =
    recorded && deriveTimelineRows(recorded).find((row) => row.kind === "worktree-setup");
  if (stint.status === "preparation-failed")
    return (
      <li className="min-w-0 border-t border-border py-2 text-muted-foreground">
        <h3 className="sr-only">{segmentLabel(stint, state)}</h3>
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
      <h3 className="sr-only">{segmentLabel(stint, state)}</h3>
      <AnimatedDisclosure
        className="mb-3 border-b border-border pb-2 text-muted-foreground"
        label={
          <>
            {label} · <time dateTime={stint.startedAt}>{fullTime(stint.startedAt, language)}</time>
            {stint.kind === "fix" && (
              <span className="block text-sm font-normal">
                {state.t.conversation.nextStart.findingsSentBack(stint.findingIds?.length ?? 0)}
              </span>
            )}
            {cause && (
              <span className="block text-sm font-normal">
                {cause.create
                  ? state.t.conversation.nextStart.createCause
                  : cause.automaticFix
                    ? state.t.conversation.nextStart.automaticFixCause
                    : cause.reReview
                      ? state.t.conversation.nextStart.reReviewCause
                      : cause.reviewNote
                        ? state.t.conversation.nextStart.sendBackCause
                        : cause.resume && stint.ticket !== null
                          ? state.t.conversation.nextStart.resumeCause(stint.ticket)
                          : cause.ticket === undefined
                            ? state.t.conversation.nextStart.cause(
                                causeStage
                                  ? stageName(state.workflow, causeStage, state.t)
                                  : cause.stage,
                              )
                            : state.t.conversation.nextStart.ticketCause(cause.ticket)}
              </span>
            )}
            {cause?.modelFallback && cause.model && (
              <span className="block text-sm font-normal">
                {state.t.conversation.nextStart.fallback(cause.modelFallback, cause.model)}
              </span>
            )}
          </>
        }
      >
        <Badge variant="secondary">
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
        {recorded?.brief?.language && (
          <p>
            {state.t.conversation.agentLanguage}:{" "}
            {recorded.brief.language === "en" ? "English" : "简体中文"}
          </p>
        )}
        {preparation?.kind === "worktree-setup" && (
          <div>
            <p>
              {state.t.timeline.ready(agentName(stint.agent, state.agents))}
              {preparation.duration === undefined
                ? ""
                : ` · ${formatDuration(preparation.duration, state.t)}`}
            </p>
            {preparation.events.map((event) =>
              event.type === "message" ? (
                <p key={event.id}>{renderCoreText(event.message, event.text, state.t)}</p>
              ) : null,
            )}
          </div>
        )}
      </AnimatedDisclosure>
      {recorded && (
        <StintStream
          stint={recorded}
          replay={!active}
          conversation
          briefStage={(() => {
            const stage = state.workflow.stages.find((entry) => entry.id === stint.stage);
            return stage ? stageName(state.workflow, stage, state.t) : stint.stage;
          })()}
          profile={state.agents.find((agent) => agent.id === stint.agent)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {(!active || handoff || stint.handoff) && <HandoffCard stint={stint} compact raw={handoff} />}
      {findings && !report && (
        <AnimatedDisclosure label={state.t.review.findings.rawReply}>
          <CodeBlock>{findings}</CodeBlock>
        </AnimatedDisclosure>
      )}
      {report && (
        <section aria-label={state.t.stints.reviewFindings}>
          <h4>{state.t.stints.reviewFindings}</h4>
          <FindingsRail
            {...report}
            anchor={(finding) => `conversation-${stint.id}-${finding.id}`}
          />
          {report.findings.map((finding) => (
            <FindingCard
              key={finding.id}
              finding={finding}
              anchor={`conversation-${stint.id}-${finding.id}`}
            />
          ))}
        </section>
      )}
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
            {proposal.path} · <Shield className="inline size-3 text-attention-foreground" />{" "}
            <span className="text-xs text-attention-foreground">
              {state.t.conversation.waitingApproval}
            </span>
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
            · <Shield className="inline size-3 text-attention-foreground" />{" "}
            <span className="text-xs text-attention-foreground">
              {state.t.conversation.waitingApproval}
            </span>
          </p>
        )}
    </li>
  );
}

function StageVisit({
  visit,
  state,
  current,
}: {
  visit: ReturnType<typeof stageVisits>[number];
  state: DrawerState;
  current: boolean;
}) {
  const { t, workflow } = state;
  const { language } = useLanguage();
  const copy = t.conversation.visit;
  const { approved: approval, reopened, stints, result } = visit;
  const position = workflow.stages.findIndex((entry) => entry.id === visit.stage);
  const stage = workflow.stages[position];
  const next = workflow.stages[position + 1];
  const name = stage ? stageName(workflow, stage, t) : visit.stage;
  const merged = current && state.item.merged;
  const history = (
    <>
      {reopened && (
        <p className="py-2 text-sm text-muted-foreground wrap-anywhere">
          {copy.reopened} · {typeof reopened.by === "string" && reopened.by} ·{" "}
          <time dateTime={reopened.at}>{fullTime(reopened.at, language)}</time> ·{" "}
          {typeof reopened.commit === "string" && reopened.commit}
        </p>
      )}
      {stints.length ? (
        <ol>
          {stints.map((stint, index) => (
            <Segment
              key={stint.id}
              stint={stint}
              state={state}
              last={current && index === stints.length - 1}
            />
          ))}
        </ol>
      ) : (
        !current && <p className="py-2 text-sm text-muted-foreground">{copy.noHistory}</p>
      )}
    </>
  );
  if (merged && stage?.gate === "merge")
    return (
      <AnimatedDisclosure
        className="border-b border-border py-2 wrap-anywhere"
        label={
          <>
            <strong>{name}</strong> ·{" "}
            <span>
              {t.conversation.merged(merged.pr, merged.commit.slice(0, 7))} ·{" "}
              <time dateTime={merged.at}>{fullTime(merged.at, language)}</time>
            </span>{" "}
            · <Badge variant="success">{t.card.shipped}</Badge>
          </>
        }
      >
        {history}
        <code>{merged.commit}</code>
      </AnimatedDisclosure>
    );
  if (!approval || !result)
    return (
      <>
        <div className="my-4 space-y-2 text-center text-sm text-muted-foreground">
          <h3 className="flex items-center gap-3 text-base font-semibold text-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            <span className="rounded-full bg-muted px-3 py-1 wrap-anywhere">{name}</span>
          </h3>
          {!current || merged ? (
            <Badge variant="warning">{copy.missing}</Badge>
          ) : (
            stage && <p>{t.conversation.stageOutput[stage.column]}</p>
          )}
        </div>
        {history}
      </>
    );
  const counts = approval.ticketCounts;
  let outcome = stints.length ? copy.stints(stints.length) : copy.noHistory;
  if (stage.gate === "spec" && result !== "unknown") outcome = copy.spec;
  else if (
    stage.gate === "tickets" ||
    (stage.column === "implement" &&
      (counts || workflow.stages.some((entry) => entry.gate === "tickets")))
  ) {
    outcome = copy.noCount;
    if (
      counts &&
      typeof counts === "object" &&
      "total" in counts &&
      "resolved" in counts &&
      typeof counts.total === "number" &&
      Number.isSafeInteger(counts.total) &&
      counts.total > 0 &&
      typeof counts.resolved === "number" &&
      Number.isSafeInteger(counts.resolved) &&
      counts.resolved >= 0 &&
      counts.resolved <= counts.total
    ) {
      outcome =
        stage.gate === "tickets"
          ? copy.created(counts.total)
          : copy.resolved(counts.resolved, counts.total);
    }
  }
  const failedChecks = approval.failedChecks;
  const exception =
    failedChecks &&
    typeof failedChecks === "object" &&
    "reason" in failedChecks &&
    typeof failedChecks.reason === "string" &&
    "checks" in failedChecks &&
    Array.isArray(failedChecks.checks)
      ? { reason: failedChecks.reason, checks: failedChecks.checks }
      : undefined;
  return (
    <AnimatedDisclosure
      className="border-b border-border py-2 wrap-anywhere"
      label={
        <span className="flex flex-wrap items-center gap-2">
          <strong>{name}</strong> · {outcome} ·{" "}
          <Badge variant={result === "passed" && !exception ? "success" : "warning"}>
            {copy[result]}
          </Badge>
          {exception && (
            <Badge variant="warning">{t.conversation.closeStage.failedChecksApproved}</Badge>
          )}
        </span>
      }
    >
      {history}
      <div className="my-4 space-y-2 text-sm text-muted-foreground">
        <p>
          <span>
            {result === "unknown"
              ? copy.unknown
              : state.t.conversation.closeStage.approved(
                  name,
                  next ? stageName(state.workflow, next, state.t) : "",
                )}
          </span>{" "}
          · {typeof approval.by === "string" && approval.by} ·{" "}
          <time dateTime={approval.at}>{fullTime(approval.at, language)}</time> ·{" "}
          <code>{typeof approval.commit === "string" && approval.commit}</code>
          {approval.unresolvedConfirmed === true && <> · {t.stints.unresolvedConfirmed}</>}
        </p>
        {exception && (
          <div>
            {exception.checks.map((check: unknown) =>
              check &&
              typeof check === "object" &&
              "name" in check &&
              "commit" in check &&
              typeof check.name === "string" &&
              typeof check.commit === "string" ? (
                <p key={JSON.stringify([check.name, check.commit])}>
                  {check.name} · {check.commit}
                </p>
              ) : null,
            )}
            <p className="whitespace-pre-wrap">{exception.reason}</p>
          </div>
        )}
      </div>
      );
    </AnimatedDisclosure>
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
  const { language } = useLanguage();
  const segments = conversationSegments(item.stints, item.activeStint);
  const visits = stageVisits(item, state.workflow, segments);
  const viewport = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const scrollbarNavigation = useRef(false);
  const disclosureSuspended = useRef(false);
  const navigatingToEnd = useRef<number | null>(null);
  const disclosureAnchor = useRef<{ summary: HTMLElement; offset: number } | null>(null);
  const touchY = useRef<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const previousActive = useRef<string | undefined>();
  useLayoutEffect(() => {
    const intent = item.nextStart;
    const attemptId = intent?.attempts.at(-1)?.id;
    const activeId =
      item.activeStint?.id === attemptId
        ? attemptId
        : item.stints.find(
            (stint) => stint.id === attemptId && stint.status !== "preparation-failed",
          )?.id;
    if (activeId && activeId !== previousActive.current) {
      following.current = true;
      if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
      setAtEnd(true);
    }
    previousActive.current = activeId;
  }, [item.activeStint?.id, item.nextStart, item.stints]);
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
            className={`mx-auto w-full max-w-4xl shrink-0 ${segments.length || visits.length > 1 || item.merged ? "" : "flex min-h-full flex-1 flex-col items-center justify-center text-center"}`}
          >
            <h2 className="sr-only">{t.conversation.title}</h2>
            {visits.map((visit, index) => (
              <StageVisit
                key={`${item.slug}:${visit.stage}:${visit.approved?.at ?? visit.reopened?.at ?? visit.stints[0]?.id ?? "current"}`}
                state={state}
                visit={visit}
                current={index === visits.length - 1 && visit.stage === item.stage}
              />
            ))}
            {!!item.checks?.length && (
              <ol>
                {item.checks.map((check) => (
                  <li key={check.name} className="py-2 text-sm text-muted-foreground">
                    {check.name} · {t.review.checks.statuses[check.status]}
                    {evidenceStale(item, check.commit) ? t.review.checks.stale : ""}
                    {" · "}
                    <span>{t.review.checks.duration(check.durationMs)}</span>
                    {check.status === "failed" && (
                      <>
                        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words">
                          {check.outputExcerpt.split("\n").slice(-10).join("\n")}
                        </pre>
                        <a
                          className="underline"
                          href={`/api/work-items/${encodeURIComponent(item.slug)}/checks/output?name=${encodeURIComponent(check.name)}&commit=${encodeURIComponent(check.commit)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t.review.checks.fullOutput(check.name)}
                        </a>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {!segments.length && !item.merged && (
              <div className="space-y-3 py-8 text-muted-foreground [&_.brief-action]:justify-center">
                <p>{t.stints.noStints}</p>
                {state.showStageAction &&
                  state.stage &&
                  !item.activeStint &&
                  item.sequence?.state !== "paused" &&
                  !nextStartPreventsManualStart(item.nextStart, item.reviewRound) && (
                    <>
                      <StageBriefPreview
                        conversational
                        item={item}
                        agents={state.agents}
                        workflows={state.workflows}
                        githubReadOnly={state.githubReadOnly}
                      />
                    </>
                  )}
              </div>
            )}
            {item.merged && state.stage?.gate !== "merge" && (
              <p
                className="my-6 border-t border-border pt-4 text-center text-sm text-muted-foreground"
                title={item.merged.commit}
              >
                {t.conversation.merged(item.merged.pr, item.merged.commit.slice(0, 7))} ·{" "}
                <time dateTime={item.merged.at}>{fullTime(item.merged.at, language)}</time>
              </p>
            )}
          </div>
        </section>
        {!atEnd && (
          <Button
            className="absolute bottom-4 left-1/2 -translate-x-1/2"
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
