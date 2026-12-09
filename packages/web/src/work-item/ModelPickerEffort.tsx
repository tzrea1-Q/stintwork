// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerModelEffort.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import type { RefObject } from "react";
import { Check } from "lucide-react";
import type { stintConfigOptions } from "@stintwork/core";
import { useLanguage } from "../i18n/language";

type Option = ReturnType<typeof stintConfigOptions>[number];
export function ModelPickerEffort({
  option,
  selected,
  name,
  change,
  list,
  search,
}: {
  option?: Option;
  selected?: string;
  name: string;
  change: (value: string) => void;
  list: RefObject<HTMLDivElement>;
  search: RefObject<HTMLInputElement>;
}) {
  const { t, language } = useLanguage();
  const chosen = selected ?? option?.currentValue;
  return (
    <div
      ref={list}
      role="radiogroup"
      aria-label={t.stints.modelPicker.effort}
      className="h-64 w-full shrink-0 overflow-auto border-t border-border bg-muted/40 p-3 sm:h-auto sm:w-48 sm:border-l sm:border-t-0"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          search.current?.focus();
          return;
        }
        const choices = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ];
        const index = choices.indexOf(document.activeElement as HTMLButtonElement);
        if (["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          const target =
            choices[
              Math.max(
                0,
                Math.min(choices.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)),
              )
            ];
          target?.focus();
          target?.click();
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const match = choices.find((choice) =>
            choice.textContent?.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()),
          );
          if (match) {
            event.preventDefault();
            match.focus();
            match.click();
          }
        }
      }}
    >
      <div
        data-model-effort-rule
        className="flex h-6.75 items-center justify-between gap-2 border-b border-border text-base text-muted-foreground"
      >
        <span className="shrink-0">
          {language === "zh-CN"
            ? t.stints.modelPicker.effort
            : (option?.name ?? t.stints.modelPicker.effort)}
        </span>
        <span className="min-w-0 truncate text-xs" title={name} data-truncate>
          {name}
        </span>
      </div>
      <div className="space-y-0.5 pt-2.5">
        {option?.options.map((entry, index) => (
          // biome-ignore lint/a11y/useSemanticElements: Custom radio rows provide roving focus.
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={chosen === entry.value}
            tabIndex={chosen === entry.value || (!chosen && index === 0) ? 0 : -1}
            className="flex h-8 w-full items-center justify-between rounded px-2 text-left text-base hover:bg-foreground/[0.09]"
            onClick={() => change(entry.value)}
          >
            {entry.value === "xhigh" ? "Extra High" : entry.name}
            {chosen === entry.value && <Check className="size-3.5" />}
          </button>
        ))}
      </div>
    </div>
  );
}
