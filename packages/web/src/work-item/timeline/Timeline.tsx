// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  type AgentProfile,
  isPermissionLevel,
  pendingStintPermissions,
  pendingStintQuestions,
  permissionPlanDetails,
  type Stint,
  type StintEvent,
  settingOption,
  stintConfigOptions,
} from "@stintwork/core";
import { Brain, ChevronRight, Eye, FilePenLine, Terminal, Wrench } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { agentName } from "../../agent-name";
import { useLanguage } from "../../i18n/language";
import { AnimatedDisclosure } from "./AnimatedDisclosure";
import { formatDuration } from "./duration";
import { LiveThinking, WorkingRow } from "./LiveProgress";
import { PendingPermissionStep } from "./PendingPermissionStep";
import { deriveTimelineRows, type TimelineRow } from "./rows";
import { SystemEvent } from "./SystemEvent";
import {
  formatToolGroupSummary,
  liveThoughtLine,
  liveWorkEntryLabel,
  summarizeToolGroup,
} from "./summary";
import { QuestionEntry, WorkEntry } from "./WorkEntry";

export function Timeline({
  stint,
  renderEvent,
  profile,
  replay = false,
}: {
  stint: Stint;
  profile?: AgentProfile;
  replay?: boolean;
  renderEvent: (
    event: StintEvent,
    index: number,
    afterWork?: boolean,
    attachedTool?: Extract<StintEvent, { type: "tool_call" }>,
    showMessageMeta?: boolean,
  ) => ReactNode;
}) {
  const { t } = useLanguage();
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const anchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore the anchor after a group toggle.
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const { element, top } = anchor.current;
    let parent = element.parentElement;
    while (parent && parent.scrollHeight <= parent.clientHeight) parent = parent.parentElement;
    if (parent) parent.scrollTop += element.getBoundingClientRect().top - top;
    anchor.current = null;
  }, [expandedGroups]);
  const [catalogOptions, setCatalogOptions] = useState<ReturnType<typeof stintConfigOptions>>([]);
  const hasSettings = stint.events.some(
    (event) =>
      event.type === "other" &&
      ["settings_carried", "settings_applied"].includes(event.kind) &&
      ["model", "reasoning_effort"].includes(String(event.update.setting)),
  );
  useEffect(() => {
    if (!hasSettings) return;
    const controller = new AbortController();
    void fetch("/api/agents/models", { signal: controller.signal })
      .then((response) => response.json())
      .then((body) => {
        const entry = body.agents?.[stint.agent];
        const options = Array.isArray(entry?.options) ? entry.options : [];
        const efforts =
          entry?.effortsByModel && typeof entry.effortsByModel === "object"
            ? Object.values(entry.effortsByModel)
            : [];
        setCatalogOptions(
          stintConfigOptions([
            {
              type: "other",
              kind: "config_option_update",
              update: { configOptions: [...options, ...efforts] },
            },
          ]),
        );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [stint.agent, hasSettings]);
  const advertised = [...stint.events].reverse().flatMap((event) => stintConfigOptions([event]));
  const pendingIds = pendingStintPermissions(stint).map(
    (request) => request.logicalRequestId ?? request.requestId,
  );
  const previousPending = useRef(new Set(pendingIds));
  useEffect(() => {
    previousPending.current = new Set(pendingIds);
  });
  const rows = deriveTimelineRows(
    replay && stint.status === "running" ? { ...stint, status: "interrupted" } : stint,
    expandedGroups,
  );
  const answerFor = (event: StintEvent): ReactNode => {
    if (event.type !== "tool_call") return null;
    const request = stint.events.find(
      (entry) => entry.type === "permission_request" && entry.toolCallId === event.toolCallId,
    );
    if (request?.type !== "permission_request") return null;
    const decision = stint.events.find(
      (entry) =>
        entry.type === "permission" &&
        entry.requestId === request.requestId &&
        entry.attemptId === request.attemptId,
    );
    if (decision?.type !== "permission") return null;
    const labels: Record<string, string> = {
      allow_once: t.needsYou.allowOnce,
      allow_always: t.needsYou.allowAlways,
      reject_once: t.needsYou.deny,
      reject_always: t.conversation.approvalAlwaysDecline,
    };
    const selected = decision.decision;
    const label =
      selected.outcome === "selected"
        ? (labels[selected.kind] ??
          request.options.find((option) => option.optionId === selected.optionId)?.name ??
          selected.optionId)
        : selected.outcome === "failed"
          ? selected.reason
          : t.stints.permissionCancelledShort;
    return (
      <div data-permission-answer className="text-muted-foreground">
        {label}
        {decision.automatic || selected.outcome !== "selected"
          ? ""
          : ` · ${t.conversation.developer}`}
      </div>
    );
  };
  const renderRow = (
    row: TimelineRow,
    index: number,
    siblings: TimelineRow[],
    finished = false,
  ): ReactNode => {
    if (row.kind === "message") {
      if (
        row.event.type === "other" &&
        ["settings_carried", "settings_applied"].includes(row.event.kind)
      ) {
        const { setting, value } = row.event.update;
        const label =
          setting === "model"
            ? t.stints.modelPicker.model
            : setting === "speed"
              ? t.stints.modelPicker.speed
              : setting === "permissionLevel"
                ? t.conversation.settingsPermission
                : t.stints.modelPicker.effort;
        const raw = String(value);
        const optionName =
          setting === "model" || setting === "reasoning_effort" || setting === "speed"
            ? [...advertised, ...catalogOptions]
                .filter((option) => settingOption([option], setting))
                .flatMap((option) => option.options)
                .find((option) => option.value === raw)?.name
            : undefined;
        const valueLabel =
          setting === "permissionLevel" && isPermissionLevel(value)
            ? t.stints.permissionLevels[value]
            : setting === "speed" && raw === "on"
              ? t.stints.modelPicker.fast
              : setting === "speed" && raw === "off"
                ? t.stints.modelPicker.standard
                : setting === "reasoning_effort" && raw === "xhigh" && optionName
                  ? "Extra High"
                  : (optionName ?? raw);
        return (
          <SystemEvent
            key={`setting:${index}`}
            label={
              label +
              " · " +
              (row.event.kind === "settings_carried"
                ? t.conversation.event.carried
                : t.conversation.settingsApplied)
            }
            context={valueLabel}
          >
            <p>
              {label}: {valueLabel} ·{" "}
              {row.event.kind === "settings_carried"
                ? t.conversation.settingsCarried
                : t.conversation.settingsApplied}
            </p>
          </SystemEvent>
        );
      }
      if (row.event.type === "other" && row.event.kind === "settings_unavailable") {
        const { setting, value, currentValue, valueName, currentName } = row.event.update;
        const label =
          setting === "model"
            ? t.stints.modelPicker.model
            : setting === "speed"
              ? t.stints.modelPicker.speed
              : t.stints.modelPicker.effort;
        return (
          <SystemEvent
            key={`setting:${index}`}
            warning
            label={`${label} · ${t.conversation.event.unavailable}`}
            context={String(valueName || value)}
          >
            {t.coreText["agent.settingUnavailable"]({
              setting: label,
              value: String(valueName || value),
              current: String(currentName || currentValue || "default"),
            })}
          </SystemEvent>
        );
      }
      const previous = siblings[index - 1];
      if (
        row.event.type === "permission_request" &&
        !replay &&
        permissionPlanDetails(row.event.details) === undefined
      ) {
        const permission = row.event;
        const request = pendingStintPermissions(stint).find(
          (entry) =>
            entry.requestId === permission.requestId && entry.attemptId === permission.attemptId,
        );
        if (request)
          return (
            <PendingPermissionStep
              key={`${request.requestId}:${request.attemptId}`}
              stintId={stint.id}
              arrived={!previousPending.current.has(request.logicalRequestId ?? request.requestId)}
              request={request}
              tool={stint.events.find(
                (event): event is Extract<StintEvent, { type: "tool_call" }> =>
                  event.type === "tool_call" && event.toolCallId === request.toolCallId,
              )}
              agent={agentName(stint.agent, profile ? [profile] : [])}
            />
          );
      }
      if (row.event.type === "question_request") {
        const requestId = row.event.requestId;
        if (
          stint.events.some(
            (event) => event.type === "question_answer" && event.requestId === requestId,
          )
        )
          return null;
      }
      if (row.event.type === "question_request" || row.event.type === "question_answer") {
        const requestId = row.event.requestId;
        return (
          <QuestionEntry
            key={`${row.event.type}:${row.event.requestId}:${index}`}
            event={row.event}
            request={
              row.event.type === "question_answer"
                ? stint.events.find(
                    (event): event is Extract<StintEvent, { type: "question_request" }> =>
                      event.type === "question_request" && event.requestId === requestId,
                  )
                : undefined
            }
            waiting={
              row.event.type === "question_request" &&
              !replay &&
              pendingStintQuestions(stint).some(
                (request) =>
                  row.event.type === "question_request" &&
                  request.requestId === row.event.requestId,
              )
            }
          />
        );
      }
      const afterWork =
        previous?.kind === "work-live" ||
        previous?.kind === "work-toggle" ||
        previous?.kind === "work-single" ||
        previous?.kind === "turn-fold" ||
        (previous?.kind === "message" &&
          (previous.event.type === "plan" ||
            previous.event.type === "permission_request" ||
            previous.event.type === "permission" ||
            previous.event.type === "question_request" ||
            previous.event.type === "question_answer"));
      return renderEvent(row.event, index, afterWork, undefined, row.final);
    }
    if (row.kind === "working") return <WorkingRow key="working" startedAt={row.startedAt} />;
    if (row.kind === "attempt-fold") return null;
    if (row.kind === "turn-fold" && !row.rows.length && row.duration !== undefined)
      return (
        <p key={`duration:${index}`} className="text-sm text-muted-foreground">
          {t.timeline.workedFor(formatDuration(row.duration, t))}
        </p>
      );
    if (row.kind === "turn-fold")
      return (
        <AnimatedDisclosure
          key={`turn:${index}`}
          label={
            row.duration === undefined
              ? t.timeline.worked
              : t.timeline.workedFor(formatDuration(row.duration, t))
          }
          description={summarizeToolGroup(
            row.rows.flatMap((child) => ("events" in child ? child.events : [])),
            t,
          )}
          trailing={
            row.endedAt ? (
              <time className="ml-auto text-xs text-muted-foreground" dateTime={row.endedAt}>
                {new Date(row.endedAt).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </time>
            ) : null
          }
          className="[&>summary]:border-b [&>summary]:border-border [&>summary]:text-sm [&>summary]:text-muted-foreground"
        >
          <div data-turn-rows className="flex flex-col gap-(--conversation-row-gap)">
            {row.rows.map((child, childIndex) => renderRow(child, childIndex, row.rows, true))}
          </div>
        </AnimatedDisclosure>
      );
    const first = row.events[0];
    const key =
      first && "id" in first ? first.id : first && "toolCallId" in first ? first.toolCallId : index;
    if (row.kind === "worktree-setup")
      return (
        <AnimatedDisclosure
          key={`setup:${key}`}
          label={`${t.timeline.ready(agentName(stint.agent, profile ? [profile] : []))}${row.duration === undefined ? "" : ` · ${formatDuration(row.duration, t)}`}`}
        >
          {row.events.map((event, eventIndex) => renderEvent(event, eventIndex))}
        </AnimatedDisclosure>
      );
    const editedTools = new Set(
      row.events.flatMap((event) => (event.type === "file_edit" ? [event.toolCallId] : [])),
    );
    const visibleEntries = row.events.filter(
      (event) =>
        !(event.type === "tool_call" && event.kind === "edit" && editedTools.has(event.toolCallId)),
    );
    if (
      row.kind === "work-single" &&
      visibleEntries.length === 1 &&
      visibleEntries[0].type !== "thought"
    )
      return (
        <WorkEntry
          key={`work:${key}`}
          event={visibleEntries[0]}
          approval={answerFor(visibleEntries[0])}
          finished={finished}
          live={false}
          worktreePath={stint.worktree.path}
        />
      );
    const entries = visibleEntries.flatMap((event) =>
      event.type === "tool_call" && event.kind === "read" && (event.locations?.length ?? 0) > 1
        ? (event.locations?.map((location) => ({ ...event, locations: [location] })) ?? [event])
        : [event],
    );
    const rendered: ReactNode[] = [];
    for (let i = 0; i < entries.length; ) {
      const entry = entries[i];
      if (entry.type === "tool_call" && entry.kind === "read") {
        let end = i + 1;
        while (end < entries.length) {
          const next = entries[end];
          if (next.type !== "tool_call" || next.kind !== "read") break;
          end++;
        }
        const reads = entries.slice(i, end);
        if (reads.length > 1) {
          rendered.push(
            <AnimatedDisclosure
              key={`reads:${i}`}
              workRow
              label={
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <Eye aria-hidden="true" className="size-4 shrink-0" />
                  <span
                    className="min-w-0 truncate"
                    data-truncate
                    title={t.timeline.read(reads.length)}
                  >
                    {t.timeline.read(reads.length)}
                  </span>
                </span>
              }
            >
              {reads.map((event, offset) => (
                <WorkEntry
                  key={
                    event.type === "tool_call"
                      ? `${event.toolCallId}:${event.locations?.[0]?.path ?? ""}:${event.locations?.[0]?.line ?? ""}`
                      : event.type === "thought"
                        ? event.id
                        : `${event.toolCallId}:${event.path}`
                  }
                  event={event}
                  approval={answerFor(event)}
                  finished={finished}
                  live={row.kind === "work-live" && i + offset === entries.length - 1}
                  worktreePath={stint.worktree.path}
                />
              ))}
            </AnimatedDisclosure>,
          );
        } else
          rendered.push(
            <WorkEntry
              key={`read:${i}`}
              event={entry}
              approval={answerFor(entry)}
              finished={finished}
              live={row.kind === "work-live" && i === entries.length - 1}
              worktreePath={stint.worktree.path}
            />,
          );
        i = end;
      } else {
        rendered.push(
          <WorkEntry
            key={
              entry.type === "thought"
                ? `thought:${entry.id}`
                : entry.type === "file_edit"
                  ? `edit:${entry.toolCallId}:${entry.path}`
                  : `tool:${entry.toolCallId}`
            }
            event={entry}
            approval={answerFor(entry)}
            finished={finished}
            live={row.kind === "work-live" && i === entries.length - 1}
            worktreePath={stint.worktree.path}
          />,
        );
        i++;
      }
    }
    if (row.kind === "work-single") return <Fragment key={`work:${key}`}>{rendered}</Fragment>;
    const latest = row.latestInProgress ?? row.events[row.events.length - 1];
    const summary = formatToolGroupSummary(row.summary, t);
    const label =
      row.kind === "work-live"
        ? latest.type === "thought"
          ? liveThoughtLine(latest.text)
          : liveWorkEntryLabel(latest, stint.worktree.path, t)
        : summary;
    const displayLabel =
      row.kind === "work-live" &&
      latest.type === "tool_call" &&
      latest.kind === "execute" &&
      latest.command &&
      latest.status === "in_progress"
        ? t.timeline.runningCommand(latest.command.trim().split(/\s+/)[0])
        : label;
    const Icon =
      row.summary.iconKind === "execute"
        ? Terminal
        : row.summary.iconKind === "read"
          ? Eye
          : row.summary.iconKind === "edit"
            ? FilePenLine
            : row.summary.iconKind === "reasoning"
              ? Brain
              : Wrench;
    return (
      <div key={row.groupId} className="min-w-0" data-work-group>
        <button
          type="button"
          aria-expanded={row.expanded}
          aria-label={
            row.kind === "work-live"
              ? t.timeline.showRunSteps(row.events.length)
              : row.hasFailure
                ? `${label}, ${t.timeline.lastCommandError}`
                : label
          }
          onClick={(event) => {
            anchor.current = {
              element: event.currentTarget,
              top: event.currentTarget.getBoundingClientRect().top,
            };
            setExpandedGroups((previous) => {
              const next = new Set(previous);
              if (next.has(row.groupId)) next.delete(row.groupId);
              else next.add(row.groupId);
              return next;
            });
          }}
          className="flex min-h-(--conversation-row-height) w-full min-w-0 items-center gap-2 rounded-sm text-left text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span title={row.hasFailure ? t.timeline.lastCommandError : undefined}>
            <Icon
              aria-hidden="true"
              className={`size-4 shrink-0 ${row.hasFailure ? "text-destructive opacity-60" : ""}`}
            />
          </span>
          <span className="min-w-0 flex-1 truncate" data-truncate title={displayLabel}>
            {displayLabel}
          </span>
          {row.kind === "work-live" && row.latestInProgress && (
            <span className="shrink-0 animate-pulse" aria-hidden="true">
              ●
            </span>
          )}
          <ChevronRight
            aria-hidden="true"
            className={`size-3 shrink-0 ${row.expanded ? "rotate-90" : ""}`}
          />
        </button>
        {row.expanded && (
          <div className="flex flex-col gap-(--conversation-row-gap)">{rendered}</div>
        )}
      </div>
    );
  };
  return (
    <div data-timeline-rows className="flex flex-col gap-(--conversation-block-gap)">
      {stint.retryConflict && (
        <SystemEvent
          label={t.conversation.event.retryConflict}
          context={stint.retryConflict.paths.join(", ")}
          warning
        >
          {stint.retryConflict.paths.map((path) => (
            <p key={path}>{path}</p>
          ))}
        </SystemEvent>
      )}
      {rows.filter((row) => row.kind !== "worktree-setup").map(renderRow)}
      {rows.some((row) => row.kind === "working") &&
        !rows.some((row) => row.kind === "work-live") &&
        pendingStintPermissions(stint).length === 0 &&
        pendingStintQuestions(stint).length === 0 && <LiveThinking />}
    </div>
  );
}
