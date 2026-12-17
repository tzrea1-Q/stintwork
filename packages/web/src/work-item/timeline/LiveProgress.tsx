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

import { Brain } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/language";
import { formatElapsed } from "./elapsed";

export function Activity({ label, icon: Icon }: { label: string; icon: typeof Brain }) {
  const ref = useRef<HTMLSpanElement>(null);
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
    <span className="flex min-h-6 min-w-0 items-center gap-1.5 px-0.5 text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height)">
      <span className="flex size-6 shrink-0 items-center justify-center">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
  return (
    <span
      ref={ref}
      data-live-activity
      data-truncate
      title={label}
      className="relative inline-block w-fit max-w-full overflow-hidden rounded-md text-muted-foreground"
    >
      {content}
      <span
        aria-hidden="true"
        data-layout-decoration
        className="live-activity-focus pointer-events-none absolute inset-y-0"
      />
    </span>
  );
}

export function LiveThinking() {
  const { t } = useLanguage();
  return <Activity label={t.timeline.thinking} icon={Brain} />;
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
    <div data-working-row className="border-b border-border pb-2">
      <div className="flex h-6 min-w-0 items-baseline gap-2 text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) text-muted-foreground tabular-nums">
        {Number.isFinite(start)
          ? t.timeline.workingFor(formatElapsed(now - start, t))
          : t.timeline.liveAction}
      </div>
    </div>
  );
}
