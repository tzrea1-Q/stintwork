// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ModelPickerContent.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code apps/web/src/components/ui/combobox.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";
import { Search } from "lucide-react";
import { useLanguage } from "../i18n/language";

export function ModelPickerList({
  query,
  setQuery,
  highlight,
  setHighlight,
  count,
  search,
  list,
  rail,
  effort,
  children,
  status,
}: {
  query: string;
  setQuery: (query: string) => void;
  highlight: number;
  setHighlight: Dispatch<SetStateAction<number>>;
  count: number;
  search: RefObject<HTMLInputElement>;
  list: RefObject<HTMLDivElement>;
  rail: RefObject<HTMLDivElement>;
  effort: RefObject<HTMLDivElement>;
  children: ReactNode;
  status: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="h-56 min-w-0 flex-1 overflow-auto bg-muted/40 p-3 sm:h-auto">
      <div
        data-model-search-rule
        className="flex h-6.75 items-center gap-2 border-b border-border focus-within:border-ring"
      >
        <Search className="size-4 text-muted-foreground" />
        <input
          type="search"
          ref={search}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          aria-activedescendant={count ? `model-option-${highlight}` : undefined}
          aria-controls="model-picker-list"
          aria-label={t.stints.modelPicker.search}
          placeholder={t.stints.modelPicker.search}
          className="w-full bg-transparent outline-none"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              list.current?.querySelector<HTMLButtonElement>(`#model-option-${highlight}`)?.click();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight((current) =>
                Math.max(0, Math.min(count - 1, current + (event.key === "ArrowDown" ? 1 : -1))),
              );
            } else if (event.key === "ArrowLeft" && !query) {
              event.preventDefault();
              rail.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
            } else if (
              event.key === "ArrowRight" &&
              event.currentTarget.selectionStart === query.length
            ) {
              event.preventDefault();
              const selected = list.current?.querySelector<HTMLButtonElement>(
                `#model-option-${highlight}`,
              );
              if (selected?.getAttribute("aria-selected") !== "true") selected?.click();
              else
                effort.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
            }
          }}
        />
      </div>
      <div
        ref={list}
        id="model-picker-list"
        role="listbox"
        aria-label={t.stints.modelPicker.model}
        className="space-y-0.5 pt-2.5"
      >
        {children}
      </div>
      {status}
    </div>
  );
}
