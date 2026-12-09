// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentCacheDirectory } from "@stintwork/agents";
import { settingOption, stintConfigOptions, type StintLogEvent } from "@stintwork/core";

type Options = ReturnType<typeof stintConfigOptions>;
export type ModelCatalogEntry = {
  options: Options;
  effortsByModel: Record<string, Options[number]>;
  probedAt?: string;
};

export function createModelCatalog(
  path = join(dirname(agentCacheDirectory()), "model-catalog.json"),
) {
  const entries: Record<string, ModelCatalogEntry> = {};
  try {
    const saved: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      for (const [agent, value] of Object.entries(saved)) {
        if (
          !value ||
          typeof value !== "object" ||
          !("options" in value) ||
          !Array.isArray(value.options)
        )
          continue;
        const options = parse(value.options);
        const effortsByModel: ModelCatalogEntry["effortsByModel"] = {};
        if (
          "effortsByModel" in value &&
          value.effortsByModel &&
          typeof value.effortsByModel === "object"
        )
          for (const [model, effort] of Object.entries(value.effortsByModel)) {
            const parsed = parse([effort])[0];
            if (parsed) effortsByModel[model] = parsed;
          }
        if (options.length)
          entries[agent] = {
            options,
            effortsByModel,
            ...("probedAt" in value && typeof value.probedAt === "string"
              ? { probedAt: value.probedAt }
              : {}),
          };
      }
    }
  } catch {
    /* Missing or damaged cache is rebuilt from session advertisements. */
  }
  function parse(raw: unknown[]): Options {
    return stintConfigOptions([
      { type: "other", kind: "config_option_update", update: { configOptions: raw } },
    ]);
  }
  function save(agent: string) {
    const temp = `${path}.${randomUUID()}`;
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const disk = createModelCatalog(path).entries;
      const current = entries[agent];
      const merged = {
        ...disk,
        [agent]: {
          ...current,
          effortsByModel: { ...disk[agent]?.effortsByModel, ...current.effortsByModel },
        },
      };
      writeFileSync(temp, JSON.stringify(merged), { flag: "wx", mode: 0o600 });
      renameSync(temp, path);
    } catch {
      /* The stint must not fail if the optional catalog cannot be stored. */
    } finally {
      try {
        rmSync(temp, { force: true });
      } catch {
        /* Optional cache cleanup. */
      }
    }
  }
  function record(agent: string, event: StintLogEvent, persist = true, fresh = false) {
    if (
      event.type !== "other" ||
      !["config_option_update", "model_options_probe"].includes(event.kind) ||
      !Array.isArray(event.update.configOptions)
    )
      return;
    const options = parse(event.update.configOptions);
    if (!options.length) return;
    const previous = entries[agent];
    const model =
      event.kind === "model_options_probe" && typeof event.update.model === "string"
        ? event.update.model
        : settingOption(options, "model")?.currentValue;
    const effort = settingOption(options, "reasoning_effort");
    const effortsByModel = { ...previous?.effortsByModel };
    if (model && effort) effortsByModel[model] = effort;
    entries[agent] = {
      options:
        event.kind === "model_options_probe" && previous
          ? previous.options
          : options.map((option) => ({
              ...option,
              currentValue: fresh
                ? option.currentValue
                : (previous?.options.find((old) => old.id === option.id)?.currentValue ??
                  option.currentValue),
            })),
      effortsByModel,
      ...(previous?.probedAt ? { probedAt: previous.probedAt } : {}),
      ...(event.kind === "model_options_probe" ? { probedAt: new Date().toISOString() } : {}),
    };
    if (persist) save(agent);
  }
  return { entries, record };
}
