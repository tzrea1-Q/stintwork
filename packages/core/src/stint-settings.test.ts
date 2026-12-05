// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { stintConfigOptions, stintSettings } from "./stint-settings.js";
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
