// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/ChatView.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/useTimelineFollow.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/timelineViewport.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineSystemDivider.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineUserMessageRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  activeStints,
  type MergeRecord,
  pendingStintPermissions,
  pendingStintQuestions,
  type Stint,
  type StintSummary,
} from "@stintwork/core";
import type { RefObject, UIEvent } from "react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { agentName } from "../agent-name";
import { StageBriefPreview } from "../BriefPreview";
import { HandoffCard } from "../HandoffCard";
import {
  CoreTextError,
  eventError,
  readResponseJson,
  renderCoreText,
  useErrorText,
  useLanguage,
} from "../i18n/language";
import { stageName } from "../i18n/workflow-names";
import { ChecksLine, LatestChecks } from "../LatestChecks";
import { StintStream } from "../StintStream";
import { shortHash } from "../short-id";
import { fullTime } from "../time";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { CodeBlock } from "../ui/CodeBlock";
import { RetainedTicket, TicketProgress } from "./TicketProgress";
import { RecordedTicketScope } from "./requests/TicketScopeChoice";
import { InspectionPanel } from "./InspectionPanel";
import { nextStartPreventsManualStart } from "./next-start";
import { AnimatedDisclosure } from "./timeline/AnimatedDisclosure";
import { formatDuration } from "./timeline/duration";
import { FixProgress, ReviewCard, ReviewReport, reviewRounds } from "./timeline/ReviewRounds";
import {
  deriveTimelineRows,
  followAfterDisclosureScroll,
  followAfterScroll,
  resolveDisclosureScrollTop,
  resolveTimelineIsAtEnd,
  stageVisits,
} from "./timeline/rows";
import { SystemEvent } from "./timeline/SystemEvent";
import type { DrawerState } from "./useDrawerState";

export function conversationSegments(stints: StintSummary[], active: Stint | null) {
  const byId = new Map(stints.map((stint) => [stint.id, stint]));
  if (active) byId.set(active.id, active);
  return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function segmentLabel(stint: StintSummary, state: DrawerState) {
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
    stint.ticket === null ? null : state.t.conversation.closeStage.stintLabel(stint.id),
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
  review,
}: {
  stint: StintSummary;
  state: DrawerState;
  review?: ReturnType<typeof reviewRounds>;
}) {
  const { language } = useLanguage();
  const active = activeStints(state.item).find((entry) => entry.id === stint.id) ?? null;
  const [replay, setReplay] = useState<Stint | null>(null);
  const [error, setError] = useErrorText({
    read: state.t.stints.readHistoryFailed,
    stale: state.t.stints.staleHistory,
  });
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
  let handoff = "";
  const findings: string[] = [];
  for (const event of recorded?.events ?? []) {
    if (event.type !== "message") continue;
    if (event.collection === "handoff") handoff += event.text;
    if (event.collection === "findings") findings.push(event.text);
  }
  const cause = stint.cause ?? recorded?.cause;
  const label = segmentLabel({ ...stint, cause }, state);
  const causeStage = cause && state.workflow.stages.find((entry) => entry.id === cause.stage);
  const preparation =
    recorded && deriveTimelineRows(recorded).find((row) => row.kind === "worktree-setup");
  const { t } = state;
  const path = (recorded ?? stint).worktree?.path;
  const failed = stint.status === "preparation-failed";
  const reason =
    cause &&
    (cause.ticketResolution
      ? t.conversation.sequence.resolving
      : cause.create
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
                      causeStage ? stageName(state.workflow, causeStage, state.t) : cause.stage,
                    )
                  : state.t.conversation.nextStart.ticketCause(cause.ticket));
  const fallback =
    cause?.modelFallback &&
    cause.model &&
    t.conversation.nextStart.fallback(cause.modelFallback, cause.model);
  const sentBack =
    stint.kind === "fix" &&
    t.conversation.nextStart.findingsSentBack(stint.findingIds?.length ?? 0);
  const context = [label, reason, sentBack].filter(Boolean).join(" · ");
  const start = (
    <SystemEvent
      className="mb-2"
      warning={failed || !!fallback}
      label={
        <>
          <strong className="shrink-0">
            {failed ? t.stints.statuses["preparation-failed"] : t.conversation.event.started}
          </strong>
          {fallback && (
            <span className="shrink-0 text-attention-foreground">
              {t.conversation.event.fallback}
            </span>
          )}
          <span className="truncate" data-truncate title={context}>
            {label}
            {reason && (
              <>
                {" "}
                · <span>{reason}</span>
              </>
            )}
            {sentBack && (
              <>
                {" "}
                · <span>{sentBack}</span>
              </>
            )}
          </span>
        </>
      }
    >
      <p>{context}</p>
      <time dateTime={stint.startedAt}>{fullTime(stint.startedAt, language)}</time>
      {fallback && <p>{fallback}</p>}
      {cause?.commit && (
        <p>
          <code>{cause.commit}</code>
        </p>
      )}
      {path && (
        <p>
          <code>{path}</code>
        </p>
      )}
      {failed && error && <p role="alert">{error}</p>}
      {failed && stint.error && (
        <p className="whitespace-pre-wrap">{eventError(stint.errorMessage, stint.error, t)}</p>
      )}
      <div>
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
      </div>
      {recorded?.brief?.language && (
        <p>
          {state.t.conversation.agentLanguage}: {t.topBar.languages[recorded.brief.language]}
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
              <p key={event.id} className="whitespace-pre-wrap">
                {renderCoreText(event.message, event.text, t)}
              </p>
            ) : null,
          )}
        </div>
      )}
    </SystemEvent>
  );
  return (
    <li className="min-w-0 border-t border-border py-2">
      <h3 className="sr-only">{segmentLabel(stint, state)}</h3>
      {start}
      {stint.cause?.mergeConflicts &&
        [...state.item.stints]
          .filter(
            (entry) =>
              entry.cause?.mergeConflicts && entry.cause.reviewNote === stint.cause?.reviewNote,
          )
          .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id))[0]
          ?.id === stint.id && (
          <SystemEvent
            label={t.review.ship.conflictTimeline(
              stint.cause.mergeConflicts.mainBranch,
              shortHash(stint.cause.mergeConflicts.mainCommit),
              stint.cause.mergeConflicts.paths.length,
            )}
          >
            <p>
              <code>{stint.cause.mergeConflicts.mainCommit}</code>
            </p>
            <ul>
              {stint.cause.mergeConflicts.paths.map((path) => (
                <li key={path}>
                  <code>{path}</code>
                </li>
              ))}
            </ul>
          </SystemEvent>
        )}
      {!failed && recorded && (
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
      {!failed && error && (
        <SystemEvent label={t.conversation.visit.noHistory} warning>
          <p role="alert">{error}</p>
        </SystemEvent>
      )}
      {!failed && (!active || handoff || stint.handoff || stint.error) && (
        <HandoffCard stint={recorded ?? stint} compact raw={handoff} />
      )}
      <RetainedTicket stint={stint} t={t} />
      {findings.length > 0 && (!review || !stint.findings || stint.kind === "fix") && (
        <AnimatedDisclosure label={state.t.review.findings.rawReply}>
          <CodeBlock>{findings.join("")}</CodeBlock>
        </AnimatedDisclosure>
      )}
      {review &&
        (stint.kind === "fix" ? (
          <FixProgress stint={stint} state={state} linked={review.reReviewed.has(stint.id)} />
        ) : (
          <ReviewReport
            stint={stint}
            state={state}
            current={review.latest === stint.id}
            references={review.references}
            raw={findings}
            baseCommit={recorded?.baseCommit}
          />
        ))}
      {stint.handoffAnswer && (
        <SystemEvent label={t.needsYou.handoffAnswered}>
          <time dateTime={stint.handoffAnswer.at}>
            {fullTime(stint.handoffAnswer.at, language)}
          </time>
          {stint.handoffAnswer.note && (
            <p className="whitespace-pre-wrap">{stint.handoffAnswer.note}</p>
          )}
        </SystemEvent>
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
              <SystemEvent
                key={decision.id}
                label={
                  decision.status === "accepted"
                    ? t.conversation.acceptedMemory
                    : t.conversation.rejectedMemory
                }
                context={path}
              >
                <code>{path}</code>
                <p>
                  {decision.by} ·{" "}
                  <time dateTime={decision.at}>{fullTime(decision.at, language)}</time>
                </p>
                <p className="whitespace-pre-wrap">{decision.reason}</p>
              </SystemEvent>
            ) : null;
          } catch {
            return null;
          }
        })}
      {state.item.memoryProposals
        ?.filter((proposal) => proposal.stintId === stint.id)
        .map((proposal) => (
          <SystemEvent
            key={proposal.id}
            label={t.conversation.memoryPending(1)}
            context={proposal.path}
            warning
          >
            <code>{proposal.path}</code>
          </SystemEvent>
        ))}
    </li>
  );
}

function MergeEvent({
  merged,
  name,
  children,
}: {
  merged: MergeRecord;
  name?: string;
  children?: React.ReactNode;
}) {
  const { language, t } = useLanguage();
  const outcome = merged.outside
    ? t.conversation.event.outside
    : t.conversation.merged(merged.pr, merged.commit.slice(0, 7));
  return (
    <SystemEvent
      className="border-b border-border py-2"
      label={
        <>
          {name && (
            <strong data-truncate className="max-w-1/3 shrink-0 truncate" title={name}>
              {name}
            </strong>
          )}
          <span data-truncate className="truncate" title={outcome}>
            {outcome}
          </span>
          <Badge variant="success">{t.card.shipped}</Badge>
        </>
      }
    >
      {children}
      <p>
        {outcome} · <time dateTime={merged.at}>{fullTime(merged.at, language)}</time>
      </p>
      <code>{merged.commit}</code>
    </SystemEvent>
  );
}

function StageVisit({
  visit,
  state,
  current,
  checks,
}: {
  visit: ReturnType<typeof stageVisits>[number];
  state: DrawerState;
  current: boolean;
  checks?: NonNullable<DrawerState["item"]["latestCheckExecution"]>;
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
  const review = stage?.gate === "evidence" ? reviewRounds(stints, current) : null;
  const [showAll, setShowAll] = useState(false);
  const selected = state.item.activeStint;
  const filter =
    current &&
    stage?.column === "implement" &&
    selected?.ticket != null &&
    !!state.item.additionalActiveStints?.length;
  const visible =
    filter && !showAll
      ? stints.filter((stint) => stint.ticket === selected.ticket || stint.ticket === null)
      : stints;
  const history = (
    <>
      {reopened && (
        <SystemEvent label={copy.reopened} context={name}>
          {typeof reopened.by === "string" && reopened.by} ·{" "}
          <time dateTime={reopened.at}>{fullTime(reopened.at, language)}</time> ·{" "}
          {typeof reopened.commit === "string" && reopened.commit}
        </SystemEvent>
      )}
      {review && stints.length ? (
        review.rounds.map((round, index) => (
          <Fragment key={round.stints[0].id}>
            {checks && index === 0 && round.stints[0].startedAt > checks.startedAt && (
              <ChecksLine item={state.item} execution={checks} />
            )}
            <ReviewCard
              key={round.stints[0].id}
              round={round}
              references={review.references}
              state={state}
              current={current && round.stints.at(-1) === stints.at(-1)}
            >
              {round.stints.map((stint, stintIndex) => (
                <Fragment key={stint.id}>
                  {checks &&
                    stintIndex > 0 &&
                    round.stints[stintIndex - 1].startedAt <= checks.startedAt &&
                    stint.startedAt > checks.startedAt && (
                      <ChecksLine item={state.item} execution={checks} />
                    )}
                  <Segment stint={stint} state={state} review={review} />
                </Fragment>
              ))}
            </ReviewCard>
            {checks &&
              round.stints[round.stints.length - 1].startedAt <= checks.startedAt &&
              (index === review.rounds.length - 1 ||
                review.rounds[index + 1].stints[0].startedAt > checks.startedAt) && (
                <ChecksLine item={state.item} execution={checks} />
              )}
          </Fragment>
        ))
      ) : stints.length ? (
        <ol>
          {filter && selected.ticket !== null && (
            <li>
              <Button
                size="xs"
                variant="ghost"
                aria-pressed={showAll}
                onClick={() => setShowAll(!showAll)}
              >
                {showAll
                  ? t.stints.briefTicket(selected.ticket, !!state.item.github)
                  : t.conversation.allTicketHistory}
              </Button>
            </li>
          )}
          {visible.map((stint, index) => (
            <Fragment key={stint.id}>
              {checks &&
                stint.startedAt > checks.startedAt &&
                (index === 0 || visible[index - 1].startedAt <= checks.startedAt) && (
                  <ChecksLine item={state.item} execution={checks} />
                )}
              <Segment key={stint.id} stint={stint} state={state} />
              {checks && index === visible.length - 1 && stint.startedAt <= checks.startedAt && (
                <ChecksLine item={state.item} execution={checks} />
              )}
            </Fragment>
          ))}
        </ol>
      ) : checks ? (
        <ChecksLine item={state.item} execution={checks} />
      ) : (
        !current && <p className="py-2 text-sm text-muted-foreground">{copy.noHistory}</p>
      )}
    </>
  );
  if (merged && stage?.gate === "merge")
    return (
      <MergeEvent merged={merged} name={name}>
        {history}
      </MergeEvent>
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
          {current &&
            stage?.column === "implement" &&
            state.item.sequence?.state !== "paused" &&
            (state.item.sequence?.state !== "waiting" ||
              !!state.item.additionalActiveStints?.length) && <RecordedTicketScope state={state} />}
        </div>
        {history}
      </>
    );
  const counts = approval.ticketCounts;
  let outcome = stints.length ? copy.stints(stints.length) : copy.noHistory;
  if (stage.gate === "spec" && result !== "unknown") outcome = copy.spec;
  else if (counts !== undefined && (stage.gate === "tickets" || stage.column === "implement")) {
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
    <SystemEvent
      className="border-b border-border py-2"
      warning={result !== "passed" || !!exception}
      label={
        <>
          <strong data-truncate className="max-w-1/3 shrink-0 truncate" title={name}>
            {name}
          </strong>
          <span className="truncate" data-truncate title={outcome}>
            {outcome}
          </span>
          <Badge
            className="shrink-0"
            variant={result === "passed" && !exception ? "success" : "warning"}
          >
            {exception && result === "passed"
              ? t.conversation.closeStage.failedChecksApproved
              : copy[result]}
          </Badge>
          {exception && result !== "passed" && (
            <span className="shrink-0 text-xs text-attention-foreground">
              {t.conversation.event.failedChecks}
            </span>
          )}
        </>
      }
    >
      {history}
      <div className="my-4 space-y-2 text-sm text-muted-foreground">
        <p>
          {name} · {outcome}
        </p>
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
          <section
            aria-label={t.conversation.closeStage.failedChecksApproved}
            className="space-y-1"
          >
            <h4 className="font-medium text-attention-foreground">
              {t.conversation.event.failedChecks}
            </h4>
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
            <p>{t.conversation.closeStage.failedReason}</p>
            <p className="whitespace-pre-wrap text-foreground">{exception.reason}</p>
          </section>
        )}
      </div>
    </SystemEvent>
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
  const segments = conversationSegments(
    [...item.stints, ...(item.additionalActiveStints ?? [])],
    item.activeStint,
  );
  const visits = stageVisits(item, state.workflow, segments);
  const execution = item.checkExecution ?? item.latestCheckExecution;
  const checkVisit =
    execution &&
    !item.merged &&
    !execution.fixStintId &&
    !(item.nextStart?.startId === execution.id && item.nextStart.cause.reReview?.fixStintId) &&
    !item.reviewChecks?.some((entry) => entry.id === execution.id)
      ? Math.max(
          0,
          visits.reduce(
            (last, visit, index) =>
              visit.stints.some((stint) => stint.startedAt <= execution.startedAt) ||
              (visit.reopened?.at && visit.reopened.at <= execution.startedAt) ||
              (index > 0 &&
                visits[index - 1].approved?.at &&
                visits[index - 1].approved!.at <= execution.startedAt)
                ? index
                : last,
            -1,
          ),
        )
      : -1;
  const viewport = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const scrollbarNavigation = useRef(false);
  const disclosureSuspended = useRef(false);
  const navigatingToEnd = useRef<number | null>(null);
  const disclosureAnchor = useRef<{ summary: HTMLElement; offset: number } | null>(null);
  const touchY = useRef<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [timelineHidden, setTimelineHidden] = useState(false);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const hidden = element.clientHeight < 1;
      element.inert = hidden;
      if (hidden) following.current = false;
      setTimelineHidden(hidden);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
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
      if (element.clientHeight < 1) return;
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
    if (following.current && viewport.current && viewport.current.clientHeight > 0)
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
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <TicketProgress state={state} />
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
            // A passive wheel event can arrive after the browser has reached the top.
            if (direction === "up" && element.scrollHeight > element.clientHeight)
              releaseFollowing();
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
          aria-hidden={timelineHidden || undefined}
          className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 sm:px-7 ${timelineHidden ? "invisible" : ""}`}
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
                checks={index === checkVisit ? (execution ?? undefined) : undefined}
              />
            ))}
            {item.merged && <LatestChecks item={item} />}
            {!segments.length && !item.merged && (
              <div className="space-y-3 py-8 text-muted-foreground [&_.brief-action]:justify-center">
                <p>{t.stints.noStints}</p>
                {state.showStageAction &&
                  state.stage &&
                  state.stage.gate !== "merge" &&
                  item.nextStart?.state !== "failed" &&
                  item.nextStart?.state !== "blocked" &&
                  !item.activeStint &&
                  item.sequence?.state !== "paused" &&
                  !nextStartPreventsManualStart(item.nextStart, item.reviewRound) && (
                    <StageBriefPreview
                      conversational
                      item={item}
                      agents={state.agents}
                      workflows={state.workflows}
                      githubReadOnly={state.githubReadOnly}
                    />
                  )}
              </div>
            )}
            {item.merged && state.stage?.gate !== "merge" && <MergeEvent merged={item.merged} />}
          </div>
        </section>
        {!atEnd && !timelineHidden && (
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
