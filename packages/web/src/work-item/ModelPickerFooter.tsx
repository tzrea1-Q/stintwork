// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerFooterControls.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397
import { ChevronUp, FilePenLine, ShieldCheck, ShieldQuestion, Zap } from "lucide-react";
import type { PermissionLevel, stintConfigOptions } from "@stintwork/core";
import { useLanguage } from "../i18n/language";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/DropdownMenu";

export function PermissionMenu({
  value,
  onChange,
  disabled = false,
}: {
  value: PermissionLevel;
  onChange: (value: PermissionLevel) => void;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  const icon = (level: PermissionLevel) =>
    level === "ask" ? ShieldQuestion : level === "autonomous" ? ShieldCheck : FilePenLine;
  const Icon = icon(value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={t.conversation.settingsPermission}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 text-xs text-muted-foreground hover:bg-foreground/[0.09]"
        >
          <Icon className="size-3.5 shrink-0" />
          <span className="hidden sm:inline">{t.stints.permissionLevels[value]}</span>
          <ChevronUp className="hidden size-3 sm:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as PermissionLevel)}
        >
          {(["ask", "edit-freely", "autonomous"] as const).map((level) => {
            const ItemIcon = icon(level);
            return (
              <DropdownMenuRadioItem key={level} value={level}>
                <ItemIcon className="size-4 shrink-0" />
                <span>
                  <span className="block">{t.stints.permissionLevels[level]}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t.stints.modelPicker.permissionDescriptions[level]}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ModelPickerFooter({
  option,
  speed,
  level,
  changeSpeed,
  changePermission,
}: {
  option?: ReturnType<typeof stintConfigOptions>[number];
  speed?: string;
  level: PermissionLevel;
  changeSpeed: (value: string) => void;
  changePermission: (value: PermissionLevel) => void;
}) {
  const { t } = useLanguage();
  const labels = t.stints.modelPicker;
  return (
    <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3 py-2">
      <div
        role="radiogroup"
        aria-label={labels.speed}
        className="rounded-lg bg-input/40 p-0.5"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !["ArrowLeft", "ArrowRight"].includes(event.key))
            return;
          const choices = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
          ];
          const index = choices.indexOf(document.activeElement as HTMLButtonElement);
          const target =
            choices[
              Math.max(
                0,
                Math.min(choices.length - 1, index + (event.key === "ArrowRight" ? 1 : -1)),
              )
            ];
          event.preventDefault();
          target?.focus();
          target?.click();
        }}
      >
        {option?.options.map((entry) => (
          // biome-ignore lint/a11y/useSemanticElements: Segmented radio buttons provide roving focus.
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={(speed ?? option.currentValue) === entry.value}
            tabIndex={(speed ?? option.currentValue) === entry.value ? 0 : -1}
            className="h-6 rounded px-2 text-xs text-muted-foreground aria-checked:bg-input/70 aria-checked:text-foreground"
            onClick={() => changeSpeed(entry.value)}
          >
            {entry.value === "on" && <Zap className="mr-1 inline size-3" />}
            {entry.value === "on"
              ? labels.fast
              : entry.value === "off"
                ? labels.standard
                : entry.name}
          </button>
        ))}
      </div>
      <PermissionMenu value={level} onChange={changePermission} />
    </div>
  );
}
