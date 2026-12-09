// SPDX-License-Identifier: Apache-2.0
import {
  isPermissionLevel,
  settingOption,
  stintConfigOptions,
  stintSettings,
  type PermissionLevel,
  type Stint,
} from "@stintwork/core";
import type { ModelCatalogEntry } from "./model-catalog.js";
import type { StartIntent } from "./next-start.js";

export type SettingsStint = Pick<Stint, "agent" | "startedAt" | "events"> & {
  brief: { permissionLevel?: PermissionLevel };
};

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
    permissionLevel: isPermissionLevel(ownPermission) ? ownPermission : permission,
  };
  const modelOption = catalog && settingOption(catalog, "model");
  const advertised =
    remembered && settingOption(stintConfigOptions(remembered.events), "model")?.currentValue;
  const model = applied.model ?? advertised;
  if (model && modelOption && !modelOption.options.some((option) => option.value === model)) {
    settings.model = modelOption.currentValue;
    settings.modelFallback = model;
  } else if (model ?? modelOption?.currentValue)
    settings.model = model ?? modelOption?.currentValue;
  for (const setting of ["reasoning_effort", "speed"] as const) {
    const value =
      applied[setting] ??
      (remembered && settingOption(stintConfigOptions(remembered.events), setting)?.currentValue) ??
      (catalog && settingOption(catalog, setting)?.currentValue);
    if (value) settings[setting] = value;
  }
  return settings;
}
