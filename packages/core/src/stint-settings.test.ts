// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { settingOption, stintConfigOptions, stintSettings } from "./stint-settings.js";
import type { StintEvent } from "./stints.js";

test("settings recover the last applied value and a newer pending choice", () => {
  const events: StintEvent[] = [
    {
      type: "other",
      kind: "settings_requested",
      update: { setting: "permissionLevel", value: "ask" },
    },
    {
      type: "other",
      kind: "settings_applied",
      update: { setting: "permissionLevel", value: "ask" },
    },
    {
      type: "other",
      kind: "settings_requested",
      update: { setting: "permissionLevel", value: "autonomous" },
    },
  ];
  expect(stintSettings(events, "edit-freely")).toEqual({
    applied: { permissionLevel: "ask" },
    pending: { permissionLevel: "autonomous" },
  });
});

test("a cancelled choice no longer waits to be applied", () => {
  const events: StintEvent[] = [
    { type: "other", kind: "settings_requested", update: { setting: "model", value: "b" } },
    { type: "other", kind: "settings_cancelled", update: { setting: "model", value: "a" } },
  ];
  expect(stintSettings(events, "ask").pending).toEqual({});
});

test("preserves option metadata, resolves categories and clears unavailable choices", () => {
  const events: StintEvent[] = [
    { type: "other", kind: "settings_requested", update: { setting: "speed", value: "on" } },
    {
      type: "other",
      kind: "settings_unavailable",
      update: { setting: "speed", value: "on", currentValue: "off" },
    },
    {
      type: "other",
      kind: "config_option_update",
      update: {
        configOptions: [
          {
            id: "vendor-model",
            category: "model",
            name: "Model",
            description: "Choose",
            currentValue: "x",
            options: [{ value: "x", name: "X", description: "Fast model" }],
          },
          {
            id: "vendor-effort",
            category: "thought_level",
            name: "Effort",
            currentValue: "low",
            options: [{ value: "low", name: "Low" }],
          },
          {
            id: "fast-mode",
            name: "Speed",
            currentValue: "off",
            options: [
              { value: "off", name: "Standard" },
              { value: "on", name: "Fast" },
            ],
          },
        ],
      },
    },
  ];
  const options = stintConfigOptions(events);
  expect(settingOption(options, "model")).toMatchObject({
    description: "Choose",
    options: [{ description: "Fast model" }],
  });
  expect(settingOption(options, "reasoning_effort")?.id).toBe("vendor-effort");
  expect(settingOption(options, "speed")?.id).toBe("fast-mode");
  expect(stintSettings(events, "ask").pending).toEqual({});
});

test("extracts advertised grouped choices and ignores malformed controls", () => {
  const events: StintEvent[] = [
    {
      type: "other",
      kind: "config_option_update",
      update: {
        configOptions: [
          null,
          {
            id: "model",
            name: "Model",
            currentValue: "a",
            options: [{ name: "Group", options: [{ name: "A", value: "a" }] }],
          },
        ],
      },
    },
  ];
  expect(stintConfigOptions(events)).toEqual([
    { id: "model", name: "Model", currentValue: "a", options: [{ value: "a", name: "A" }] },
  ]);
});
