// SPDX-License-Identifier: Apache-2.0
import {
  isPermissionLevel,
  settingOption,
  stintConfigOptions,
  stintSettings,
  type PermissionLevel,
  type Stint,
  type StintSettings,
} from "@stintwork/core";
import type { ModelCatalogEntry } from "./model-catalog.js";
import type { StartIntent } from "./next-start.js";

export type SettingsStint = Pick<Stint, "agent" | "startedAt" | "events"> & {
  brief: { permissionLevel?: PermissionLevel };
};

export function chosenModelChoice(
  stints: SettingsStint[],
): { agent: string; model: string } | undefined {
  let choice: { agent: string; model: string } | undefined;
  for (const stint of [...stints].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    for (const event of stint.events) {
      if (
        event.type === "other" &&
        ["settings_requested", "settings_cancelled"].includes(event.kind) &&
        event.update.setting === "model" &&
        event.update.source !== "start" &&
        typeof event.update.value === "string" &&
        event.update.value
      )
        choice = { agent: stint.agent, model: event.update.value };
    }
  }
  return choice;
}

export function chosenModelAgent(stints: SettingsStint[]): string | undefined {
  return chosenModelChoice(stints)?.agent;
}

export function nextStartSettings(
  workItem: SettingsStint[],
  project: SettingsStint[],
  agent: string,
  permission: PermissionLevel,
  catalog: ModelCatalogEntry["options"] | undefined,
): StartIntent["settings"] {
  const latest = (stints: SettingsStint[]) =>
    [...stints].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const own = latest(workItem);
  const chosen: StintSettings = {};
  for (const stint of [...workItem].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    for (const event of stint.events) {
      if (
        event.type !== "other" ||
        !["settings_requested", "settings_cancelled"].includes(event.kind) ||
        event.update.source === "start"
      )
        continue;
      const { setting, value } = event.update;
      if (
        (setting === "model" ||
          setting === "reasoning_effort" ||
          setting === "speed" ||
          (setting === "permissionLevel" && isPermissionLevel(value))) &&
        typeof value === "string" &&
        value
      )
        chosen[setting] = value;
    }
  }
  const remembered =
    latest(workItem.filter((stint) => stint.agent === agent)) ??
    latest(project.filter((stint) => stint.agent === agent));
  const applied = remembered
    ? stintSettings(remembered.events, remembered.brief.permissionLevel ?? permission).applied
    : {};
  const ownPermission = own
    ? stintSettings(own.events, own.brief.permissionLevel ?? permission).applied.permissionLevel
    : permission;
  const settings: StartIntent["settings"] = {
    permissionLevel: isPermissionLevel(chosen.permissionLevel)
      ? chosen.permissionLevel
      : isPermissionLevel(ownPermission)
        ? ownPermission
        : permission,
  };
  const modelOption = catalog && settingOption(catalog, "model");
  const advertised =
    remembered && settingOption(stintConfigOptions(remembered.events), "model")?.currentValue;
  const model = chosen.model ?? applied.model ?? advertised;
  if (model && modelOption && !modelOption.options.some((option) => option.value === model)) {
    settings.model = modelOption.currentValue;
    settings.modelFallback = model;
  } else if (model ?? modelOption?.currentValue)
    settings.model = model ?? modelOption?.currentValue;
  for (const setting of ["reasoning_effort", "speed"] as const) {
    const value =
      chosen[setting] ??
      applied[setting] ??
      (remembered && settingOption(stintConfigOptions(remembered.events), setting)?.currentValue) ??
      (catalog && settingOption(catalog, setting)?.currentValue);
    if (value) settings[setting] = value;
  }
  return settings;
}
