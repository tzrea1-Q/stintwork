// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/AnimatedHeight.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { ChevronRight } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useState, type ReactNode } from "react";
import { cn } from "../../ui/cn";
import { tween, useReducedMotionSafe } from "../../ui/motion";

export function AnimatedDisclosure({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [present, setPresent] = useState(false);
  const reduced = useReducedMotionSafe();
  function toggle() {
    setPresent(!open || !reduced);
    setOpen(!open);
  }
  return (
    <details open={open || present} className={cn("group/disclosure min-w-0", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: summary supplies native keyboard behavior and preserves scroll anchoring. */}
      <summary
        role="button"
        aria-expanded={open}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          }
        }}
        onClick={(event) => {
          event.preventDefault();
          toggle();
        }}
        className="flex min-h-(--conversation-row-height) cursor-pointer list-none items-center gap-1 rounded-sm text-(length:--conversation-row-font-size) leading-(--conversation-row-line-height) focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
      >
        <span className="min-w-0">{label}</span>
        <ChevronRight
          className={cn("size-icon-sm shrink-0", open && "rotate-90")}
          aria-hidden="true"
        />
      </summary>
      <AnimatePresence initial={false} onExitComplete={() => setPresent(false)}>
        {open && (
          <m.div
            key="content"
            initial={reduced ? false : { height: 0 }}
            animate={{ height: "auto" }}
            exit={reduced ? undefined : { height: 0 }}
            transition={reduced ? { duration: 0 } : tween.disclosure}
            className="overflow-hidden"
          >
            {children}
          </m.div>
        )}
      </AnimatePresence>
    </details>
  );
}
