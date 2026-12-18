// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  pendingStintPermissions,
  pendingStintQuestions,
  isPermissionLevel,
  permissionPlanDetails,
  settingOption,
  stintConfigOptions,
  type AgentProfile,
  type Stint,
  type StintEvent,
} from "@stintwork/core";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { agentName } from "../../agent-name";
import { useLanguage } from "../../i18n/language";
import { AnimatedDisclosure } from "./AnimatedDisclosure";
import { deriveTimelineRows, type TimelineRow } from "./rows";
import { formatDuration } from "./duration";
import { LiveThinking, WorkingRow } from "./LiveProgress";
import { QuestionEntry, WorkEntry } from "./WorkEntry";
import { PendingPermissionStep } from "./PendingPermissionStep";
import { summarizeToolGroup } from "./summary";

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
  );
  const renderRow = (
    row: TimelineRow,
    index: number,
    siblings: TimelineRow[],
    finished = false,
  ): ReactNode => {
    const next = siblings[index + 1];
    if (
      row.kind === "work-single" &&
      row.events[0].type === "tool_call" &&
      next?.kind === "message" &&
      next.event.type === "permission_request" &&
      permissionPlanDetails(next.event.details) === undefined &&
      next.event.toolCallId === row.events[0].toolCallId
    )
      return null;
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
          <p key={`setting:${index}`} className="text-sm text-muted-foreground">
            {label}: {valueLabel} ·{" "}
            {row.event.kind === "settings_carried"
              ? t.conversation.settingsCarried
              : t.conversation.settingsApplied}
          </p>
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
          <p key={`setting:${index}`} className="text-sm text-muted-foreground">
            {t.coreText["agent.settingUnavailable"]({
              setting: label,
              value: String(valueName || value),
              current: String(currentName || currentValue || "default"),
            })}
          </p>
        );
      }
      const previous = siblings[index - 1];
      if (
        row.event.type === "permission_request" &&
        permissionPlanDetails(row.event.details) === undefined &&
        previous?.kind === "work-single" &&
        previous.events[0].type === "tool_call" &&
        previous.events[0].toolCallId === row.event.toolCallId
      ) {
        const permission = row.event;
        const waiting =
          !replay &&
          pendingStintPermissions(stint).find(
            (request) =>
              request.requestId === permission.requestId &&
              request.attemptId === permission.attemptId,
          );
        if (waiting)
          return (
            <PendingPermissionStep
              key={`${permission.requestId}:${permission.attemptId}`}
              stintId={stint.id}
              arrived={!previousPending.current.has(waiting.logicalRequestId ?? waiting.requestId)}
              request={waiting}
              tool={previous.events[0]}
              agent={agentName(stint.agent, profile ? [profile] : [])}
            />
          );
        return (
          <WorkEntry
            key={`permission-step:${index}`}
            event={previous.events[0]}
            finished={finished}
            worktreePath={stint.worktree.path}
            approval={renderEvent(row.event, index, false, previous.events[0])}
          />
        );
      }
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
      return renderEvent(row.event, index, afterWork, undefined, previous?.kind === "turn-fold");
    }
    if (row.kind === "working") return <WorkingRow key="working" startedAt={row.startedAt} />;
    if (row.kind === "attempt-fold") return null;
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
    if (visibleEntries.length === 1 && visibleEntries[0].type !== "thought")
      return (
        <WorkEntry
          key={`work:${key}`}
          event={visibleEntries[0]}
          finished={finished}
          live={row.kind === "work-live"}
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
            finished={finished}
            live={row.kind === "work-live" && i === entries.length - 1}
            worktreePath={stint.worktree.path}
          />,
        );
        i++;
      }
    }
    return (
      <Fragment key={`work:${key}`}>
        {entries.length > 1 ? (
          <div className="flex max-h-[min(18rem,50dvh)] flex-col gap-(--conversation-row-gap) overflow-y-auto">
            {rendered}
          </div>
        ) : (
          rendered
        )}
      </Fragment>
    );
  };
  return (
    <div data-timeline-rows className="flex flex-col gap-(--conversation-block-gap)">
      {rows.filter((row) => row.kind !== "worktree-setup").map(renderRow)}
      {rows.some((row) => row.kind === "working") &&
        !rows.some((row) => row.kind === "work-live") &&
        pendingStintPermissions(stint).length === 0 &&
        pendingStintQuestions(stint).length === 0 && <LiveThinking />}
    </div>
  );
}
