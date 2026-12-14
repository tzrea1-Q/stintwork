// SPDX-License-Identifier: Apache-2.0
import { isPermissionLevel, type PermissionLevel } from "./permission-levels.js";
import type { StintEvent } from "./stints.js";

export type StintSetting = "permissionLevel" | "model" | "reasoning_effort" | "speed";
export type StintSettings = Partial<Record<StintSetting, string>>;

export function settingOption<T extends { id: string; category?: string | null }>(
  options: readonly T[],
  setting: Exclude<StintSetting, "permissionLevel">,
): T | undefined {
  const category =
    setting === "model" ? "model" : setting === "reasoning_effort" ? "thought_level" : "speed";
  const ids = setting === "speed" ? ["fast-mode", "speed"] : [setting];
  return (
    options.find((option) => option.category === category) ??
    options.find((option) => ids.includes(option.id))
  );
}

export function stintSettings(events: readonly StintEvent[], initial: PermissionLevel) {
  const applied: StintSettings = { permissionLevel: initial };
  const pending: StintSettings = {};
  for (const event of events) {
    if (
      event.type !== "other" ||
      ![
        "settings_requested",
        "settings_applied",
        "settings_unavailable",
        "settings_cancelled",
      ].includes(event.kind)
    )
      continue;
    const { setting, value } = event.update;
    if (
      (setting !== "permissionLevel" &&
        setting !== "model" &&
        setting !== "reasoning_effort" &&
        setting !== "speed") ||
      typeof value !== "string" ||
      !value ||
      (setting === "permissionLevel" && !isPermissionLevel(value))
    )
      continue;
    if (event.kind === "settings_requested") pending[setting] = value;
    else if (event.kind === "settings_cancelled") delete pending[setting];
    else if (event.kind === "settings_unavailable") {
      if (pending[setting] === value) delete pending[setting];
      if (applied[setting] === value) {
        const current = event.update.currentValue;
        if (typeof current === "string" && current) applied[setting] = current;
        else delete applied[setting];
      }
    } else {
      applied[setting] = value;
      if (pending[setting] === value) delete pending[setting];
    }
  }
  return { applied, pending };
}

export function stintConfigOptions(events: readonly StintEvent[]): {
  id: string;
  name: string;
  category?: string;
  description?: string;
  currentValue: string;
  options: { value: string; name: string; description?: string }[];
}[] {
  const update = [...events]
    .reverse()
    .find((event) => event.type === "other" && event.kind === "config_option_update");
  const raw: unknown[] =
    update?.type === "other" && Array.isArray(update.update.configOptions)
      ? update.update.configOptions
      : [];
  return raw.flatMap((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      !("id" in item) ||
      typeof item.id !== "string" ||
      !("name" in item) ||
      typeof item.name !== "string" ||
      !("currentValue" in item) ||
      typeof item.currentValue !== "string" ||
      !("options" in item) ||
      !Array.isArray(item.options)
    )
      return [];
    const choices: unknown[] = item.options.flatMap((option: unknown) =>
      option && typeof option === "object" && "options" in option && Array.isArray(option.options)
        ? option.options
        : [option],
    );
    const options = choices.flatMap((option) =>
      option &&
      typeof option === "object" &&
      "value" in option &&
      typeof option.value === "string" &&
      "name" in option &&
      typeof option.name === "string"
        ? [
            {
              value: option.value,
              name: option.name,
              ...("description" in option && typeof option.description === "string"
                ? { description: option.description }
                : {}),
            },
          ]
        : [],
    );
    return [
      {
        id: item.id,
        name: item.name,
        currentValue: item.currentValue,
        options,
        ...("category" in item && typeof item.category === "string"
          ? { category: item.category }
          : {}),
        ...("description" in item && typeof item.description === "string"
          ? { description: item.description }
          : {}),
      },
    ];
  });
}
