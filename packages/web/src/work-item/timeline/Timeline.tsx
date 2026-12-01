// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { AgentProfile, Stint, StintEvent } from "@stintwork/core";
import { useState, type ReactNode } from "react";
import { agentName } from "../../agent-name";
import { useLanguage } from "../../i18n/language";
import { Disclosure } from "../../ui/Disclosure";
import { deriveTimelineRows, type TimelineRow } from "./rows";
import { formatDuration } from "./duration";
import { liveThoughtLine, summarizeToolGroup } from "./summary";

function TimelineDisclosure({
  label,
  className,
  children,
}: {
  label: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure
      label={label}
      className={className}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      {open ? children : null}
    </Disclosure>
  );
}

export function Timeline({
  stint,
  renderEvent,
  profile,
}: {
  stint: Stint;
  profile?: AgentProfile;
  renderEvent: (event: StintEvent, index: number) => ReactNode;
}) {
  const { t } = useLanguage();
  const rows = deriveTimelineRows(stint);
  const renderRow = (row: TimelineRow, index: number): ReactNode => {
    if (row.kind === "message") return renderEvent(row.event, index);
    if (row.kind === "working" || row.kind === "attempt-fold") return null;
    if (row.kind === "turn-fold")
      return (
        <TimelineDisclosure
          key={`turn:${index}`}
          label={
            row.duration === undefined
              ? t.timeline.worked
              : t.timeline.workedFor(formatDuration(row.duration, t))
          }
          className="border-b border-border"
        >
          {row.rows.map(renderRow)}
        </TimelineDisclosure>
      );
    const first = row.events[0];
    const key =
      first && "id" in first ? first.id : first && "toolCallId" in first ? first.toolCallId : index;
    if (row.kind === "worktree-setup")
      return (
        <TimelineDisclosure
          key={`setup:${key}`}
          label={`${t.timeline.ready(agentName(stint.agent, profile ? [profile] : []))}${row.duration === undefined ? "" : ` · ${formatDuration(row.duration, t)}`}`}
        >
          {row.events.map(renderEvent)}
        </TimelineDisclosure>
      );
    const thought = [...row.events].reverse().find((event) => event.type === "thought");
    const label =
      row.kind === "work-live" && thought?.type === "thought"
        ? liveThoughtLine(thought.text) || t.timeline.thinking
        : summarizeToolGroup(row.events, t);
    return (
      <TimelineDisclosure key={`work:${key}`} label={label} className="border-b border-border">
        {row.events.map(renderEvent)}
      </TimelineDisclosure>
    );
  };
  return <>{rows.map(renderRow)}</>;
}
