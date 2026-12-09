// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelListRow.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import { Check, Star } from "lucide-react";
import { useLanguage } from "../i18n/language";
import { AgentIcon } from "../ui/AgentIcon";

export function ModelListRow({
  agent,
  name,
  index,
  active,
  highlighted,
  favourite,
  select,
  toggle,
}: {
  agent: string;
  name: string;
  index: number;
  active: boolean;
  highlighted: boolean;
  favourite: boolean;
  select: () => void;
  toggle: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div
      className={`group flex h-8 items-center rounded hover:bg-foreground/[0.09] ${highlighted ? "bg-foreground/[0.09]" : ""}`}
    >
      <button
        type="button"
        role="option"
        id={`model-option-${index}`}
        aria-selected={active}
        tabIndex={-1}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2 text-left text-base font-normal"
        onClick={select}
      >
        <span className="shrink-0 text-muted-foreground">
          <AgentIcon agent={agent} name={agent} />
        </span>
        <span className="truncate" data-truncate title={name}>
          {name}
        </span>
        {active && <Check className="size-3.5 shrink-0" />}
      </button>
      <button
        type="button"
        aria-label={favourite ? t.stints.modelPicker.unfavourite : t.stints.modelPicker.favourite}
        className={`px-2 focus:opacity-100 group-hover:opacity-100 ${highlighted || favourite ? "opacity-100" : "opacity-0"}`}
        onClick={toggle}
      >
        <Star
          className={`size-3 ${favourite ? "text-attention" : "text-muted-foreground"}`}
          fill={favourite ? "currentColor" : "none"}
        />
      </button>
    </div>
  );
}
