// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  pendingStintPermissions,
  pendingStintQuestions,
  type AgentProfile,
  type Stint,
  type StintEvent,
} from "@stintwork/core";
import { Fragment, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { agentName } from "../../agent-name";
import { useLanguage } from "../../i18n/language";
import { AnimatedDisclosure } from "./AnimatedDisclosure";
import { deriveTimelineRows, type TimelineRow } from "./rows";
import { formatDuration } from "./duration";
import { LiveThinking, WorkingRow } from "./LiveProgress";
import { QuestionEntry, WorkEntry } from "./WorkEntry";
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
  ) => ReactNode;
}) {
  const { t } = useLanguage();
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
      next.event.kind !== "switch_mode" &&
      next.event.toolCallId === row.events[0].toolCallId
    )
      return null;
    if (row.kind === "message") {
      const previous = siblings[index - 1];
      if (
        row.event.type === "permission_request" &&
        row.event.kind !== "switch_mode" &&
        previous?.kind === "work-single" &&
        previous.events[0].type === "tool_call" &&
        previous.events[0].toolCallId === row.event.toolCallId
      ) {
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
      if (row.event.type === "question_request" || row.event.type === "question_answer")
        return (
          <QuestionEntry
            key={`${row.event.type}:${row.event.requestId}:${index}`}
            event={row.event}
          />
        );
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
      return renderEvent(row.event, index, afterWork);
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
          className="[&>summary]:border-b [&>summary]:border-border [&>summary]:pb-1.5"
        >
          {row.rows.map((child, childIndex) => renderRow(child, childIndex, row.rows, true))}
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
    const entries = row.events
      .filter(
        (event) =>
          !(
            event.type === "tool_call" &&
            event.kind === "edit" &&
            editedTools.has(event.toolCallId)
          ),
      )
      .flatMap((event) =>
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
            <div key={`reads:${i}`} className="min-w-0">
              <p className="flex items-center gap-2 py-0.5 text-sm text-muted-foreground">
                <Eye aria-hidden="true" className="size-4 shrink-0" />
                {t.timeline.read(reads.length)}
              </p>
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
            </div>,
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
    if (entries.length > 1)
      return (
        <AnimatedDisclosure key={`work:${key}`} label={summarizeToolGroup(entries, t)}>
          <div className="max-h-[min(18rem,50dvh)] overflow-y-auto">{rendered}</div>
        </AnimatedDisclosure>
      );
    return <Fragment key={`work:${key}`}>{rendered}</Fragment>;
  };
  return (
    <>
      {rows.filter((row) => row.kind !== "worktree-setup").map(renderRow)}
      {rows.some((row) => row.kind === "working") &&
        !rows.some((row) => row.kind === "work-live") &&
        pendingStintPermissions(stint).length === 0 &&
        pendingStintQuestions(stint).length === 0 && <LiveThinking />}
    </>
  );
}
