// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkEntryRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import {
  pendingStintPermissions,
  pendingStintQuestions,
  type AgentProfile,
  type Stint,
  type StintEvent,
} from "@stintwork/core";
import type { ReactNode } from "react";
import { agentName } from "../../agent-name";
import { useLanguage } from "../../i18n/language";
import { AnimatedDisclosure } from "./AnimatedDisclosure";
import { deriveTimelineRows, type TimelineRow } from "./rows";
import { formatDuration } from "./duration";
import { summarizeToolGroup } from "./summary";
import { LiveThinking, LiveWork, WorkingRow } from "./LiveProgress";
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
  ) => ReactNode;
}) {
  const { t } = useLanguage();
  const rows = deriveTimelineRows(
    replay && stint.status === "running" ? { ...stint, status: "interrupted" } : stint,
  );
  const renderRow = (row: TimelineRow, index: number, siblings: TimelineRow[]): ReactNode => {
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
          {row.rows.map(renderRow)}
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
    if (row.kind === "work-live")
      return (
        <LiveWork
          key={`work:${key}`}
          events={row.events}
          worktreePath={stint.worktree.path}
          renderEvent={(event, eventIndex) => (
            <WorkEntry
              key={eventIndex}
              event={event as (typeof row.events)[number]}
              worktreePath={stint.worktree.path}
            />
          )}
        />
      );
    if (row.kind === "work-single")
      return (
        <WorkEntry key={`work:${key}`} event={row.events[0]} worktreePath={stint.worktree.path} />
      );
    const label = summarizeToolGroup(row.events, t);
    return (
      <AnimatedDisclosure key={`work:${key}`} label={label}>
        {row.events.map((event) => (
          <WorkEntry
            key={
              event.type === "thought"
                ? `thought:${event.id}`
                : event.type === "file_edit"
                  ? `edit:${event.toolCallId}:${event.path}`
                  : `tool:${event.toolCallId}`
            }
            event={event}
            worktreePath={stint.worktree.path}
          />
        ))}
      </AnimatedDisclosure>
    );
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
