// SPDX-License-Identifier: Apache-2.0
import { isPermissionLevel, type PermissionLevel } from "./permission-levels.js";
import type { StintEvent } from "./stints.js";

export type StintSetting = "permissionLevel" | "model" | "reasoning_effort";
export type StintSettings = Partial<Record<StintSetting, string>>;

export function stintSettings(events: readonly StintEvent[], initial: PermissionLevel) {
  const applied: StintSettings = { permissionLevel: initial };
  const pending: StintSettings = {};
  for (const event of events) {
    if (event.type !== "other" || !["settings_requested", "settings_applied"].includes(event.kind))
      continue;
    const { setting, value } = event.update;
    if (
      (setting !== "permissionLevel" && setting !== "model" && setting !== "reasoning_effort") ||
      typeof value !== "string" ||
      !value ||
      (setting === "permissionLevel" && !isPermissionLevel(value))
    )
      continue;
    if (event.kind === "settings_requested") pending[setting] = value;
    else {
      applied[setting] = value;
      if (pending[setting] === value) delete pending[setting];
    }
  }
  return { applied, pending };
}

export function stintConfigOptions(events: readonly StintEvent[]): {
  id: string;
  name: string;
  currentValue: string;
  options: { value: string; name: string }[];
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
        ? [{ value: option.value, name: option.name }]
        : [],
    );
    return [{ id: item.id, name: item.name, currentValue: item.currentValue, options }];
  });
}
