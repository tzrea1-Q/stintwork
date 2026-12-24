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

// A later choice can come from an earlier ticket. Older logs only have start order.
function choices(stints: SettingsStint[]) {
  return stints
    .flatMap((stint) =>
      stint.events.flatMap((event) => {
        if (
          event.type !== "other" ||
          !["settings_requested", "settings_cancelled"].includes(event.kind) ||
          event.update.source === "start"
        )
          return [];
        const { setting, value, requestedAt } = event.update;
        if (typeof value !== "string" || !value) return [];
        return [
          {
            agent: stint.agent,
            setting,
            value,
            at: typeof requestedAt === "string" ? requestedAt : stint.startedAt,
          },
        ];
      }),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function chosenModelChoice(
  stints: SettingsStint[],
): { agent: string; model: string } | undefined {
  const choice = choices(stints)
    .reverse()
    .find((entry) => entry.setting === "model");
  return choice && { agent: choice.agent, model: choice.value };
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
  for (const { setting, value } of choices(workItem)) {
    if (
      setting === "model" ||
      setting === "reasoning_effort" ||
      setting === "speed" ||
      (setting === "permissionLevel" && isPermissionLevel(value))
    )
      chosen[setting] = value;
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
