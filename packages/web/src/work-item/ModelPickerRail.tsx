// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelPickerSidebar.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import type { RefObject } from "react";
import { Star } from "lucide-react";
import { agentUnavailable, type AgentProfile } from "@stintwork/core";
import { translateCoreText, useLanguage } from "../i18n/language";
import { AgentIcon } from "../ui/AgentIcon";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/Tooltip";

export function ModelPickerRail({
  agents,
  fixedAgent,
  selected,
  view,
  onView,
  rail,
  search,
}: {
  agents: readonly AgentProfile[];
  fixedAgent: boolean;
  selected: string;
  view: string;
  onView: (value: string) => void;
  rail: RefObject<HTMLDivElement>;
  search: RefObject<HTMLInputElement>;
}) {
  const { t } = useLanguage();
  const labels = t.stints.modelPicker;
  return (
    <div
      ref={rail}
      role="toolbar"
      aria-label={labels.agents}
      className="flex w-11 shrink-0 flex-col gap-1 border-r border-border bg-muted/30 p-1"
      onKeyDown={(event) => {
        if (!["ArrowDown", "ArrowUp", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        if (event.key === "ArrowRight") {
          search.current?.focus();
          return;
        }
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[
          Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
        ]?.focus();
      }}
    >
      <button
        type="button"
        aria-label={labels.favourites}
        aria-pressed={view === "favourites"}
        onClick={() => onView("favourites")}
        className="flex size-9 items-center justify-center rounded hover:bg-foreground/[0.09]"
      >
        <Star className="size-5" fill="currentColor" />
      </button>
      <div className="border-b border-border" />
      {agents.map((agent) => {
        const unavailable = agentUnavailable(agent);
        const locked = fixedAgent && agent.id !== selected;
        return (
          <Tooltip key={agent.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={agent.displayName}
                aria-pressed={view === agent.id}
                aria-disabled={locked || (!!unavailable && fixedAgent)}
                onClick={() => {
                  if (!locked && (!unavailable || !fixedAgent)) onView(agent.id);
                }}
                className={`relative flex size-9 items-center justify-center rounded hover:bg-foreground/[0.09] ${locked || unavailable ? "opacity-40" : ""} ${view === agent.id ? "after:absolute after:right-0 after:h-5 after:w-0.75 after:rounded-full after:bg-primary" : ""}`}
              >
                <AgentIcon agent={agent.id} name={agent.displayName} size={20} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">
              {locked
                ? labels.selectedPerStint
                : unavailable
                  ? translateCoreText(unavailable, t)
                  : agent.displayName}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
