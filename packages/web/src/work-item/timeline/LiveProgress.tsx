// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/MessagesTimeline.logic.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineWorkGroupRows.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/WorkLog.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineRowParts.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/TimelineToolActivityIcon.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/lib/visibleAnimation.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/lib/tickTextContent.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/chat/AgentElapsed.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { StintEvent } from "@stintwork/core";
import { Brain, Eye, FilePenLine, Search, Terminal, Wrench } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "../../i18n/language";
import { liveThoughtLine, liveWorkEntryLabel } from "./summary";
import { formatElapsed } from "./elapsed";

type WorkEvent = Extract<StintEvent, { type: "thought" | "tool_call" | "file_edit" }>;

function Activity({ label, icon: Icon }: { label: string; icon: typeof Brain }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let visible = false;
    const update = () => {
      element.style.setProperty(
        "--visible-animation-state",
        visible && document.visibilityState === "visible" ? "running" : "paused",
      );
    };
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
          });
    observer?.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const content = (
    <span className="flex min-h-6 min-w-0 items-center gap-1.5 px-0.5 text-sm leading-relaxed">
      <span className="flex size-6 shrink-0 items-center justify-center">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <span className="min-w-0 truncate" title={label}>
        {label}
      </span>
    </span>
  );
  return (
    <div
      ref={ref}
      data-live-activity
      data-truncate
      title={label}
      className="relative w-fit max-w-full overflow-hidden rounded-md text-muted-foreground"
    >
      {content}
      <span
        aria-hidden="true"
        data-layout-decoration
        className="live-activity-focus pointer-events-none absolute inset-y-0 select-none"
      >
        <span className="live-activity-focus-counter block">
          <span className="live-activity-focus-aligned block text-foreground">{content}</span>
        </span>
      </span>
    </div>
  );
}

export function LiveThinking() {
  const { t } = useLanguage();
  return <Activity label={t.timeline.thinking} icon={Brain} />;
}

export function LiveWork({
  events,
  renderEvent,
  worktreePath,
}: {
  events: WorkEvent[];
  worktreePath?: string;
  renderEvent: (event: StintEvent, index: number) => ReactNode;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const thought = [...events].reverse().find((event) => event.type === "thought");
  const tool =
    [...events]
      .reverse()
      .find(
        (event): event is Extract<WorkEvent, { type: "tool_call" }> =>
          event.type === "tool_call" &&
          (event.status === "in_progress" || event.status === "pending"),
      ) ??
    [...events]
      .reverse()
      .find(
        (event): event is Exclude<WorkEvent, { type: "thought" }> =>
          event.type === "tool_call" || event.type === "file_edit",
      );
  const icon = !tool
    ? Brain
    : tool.type === "file_edit"
      ? FilePenLine
      : tool.kind === "execute"
        ? Terminal
        : tool.kind === "search"
          ? Search
          : tool.kind === "read"
            ? Eye
            : tool.kind === "edit" || tool.kind === "delete" || tool.kind === "move"
              ? FilePenLine
              : Wrench;
  const label = tool ? liveWorkEntryLabel(tool, worktreePath, t) : t.timeline.thinking;
  const thoughtLabel = thought ? liveThoughtLine(thought.text) : "";
  return (
    <div className="border-b border-border pb-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full min-w-0 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {thought && (
          <span className="flex min-w-0 items-start gap-1.5 px-0.5 text-sm text-muted-foreground">
            <span className="flex size-6 shrink-0 items-center justify-center">
              <Brain aria-hidden="true" className="size-4" />
            </span>
            <span className="line-clamp-4" data-truncate title={thoughtLabel}>
              {thoughtLabel}
            </span>
          </span>
        )}
        <Activity label={label} icon={icon} />
      </button>
      {open && <div>{events.map(renderEvent)}</div>}
    </div>
  );
}

export function WorkingRow({ startedAt }: { startedAt?: string }) {
  const { t } = useLanguage();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const start = startedAt ? Date.parse(startedAt) : NaN;
  return (
    <div data-working-row className="border-b border-border pb-2 pt-1">
      <div className="flex h-6 min-w-0 items-baseline gap-2 px-1 text-sm leading-relaxed text-muted-foreground tabular-nums">
        {Number.isFinite(start)
          ? t.timeline.workingFor(formatElapsed(now - start, t))
          : t.timeline.liveAction}
      </div>
    </div>
  );
}
