// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { nextStartSettings, type SettingsStint } from "./next-start-settings.js";

const event = (setting: string, value: string) => ({
  type: "other" as const,
  kind: "settings_applied",
  update: { setting, value },
});
const stint = (
  agent: string,
  startedAt: string,
  permissionLevel: "ask" | "autonomous",
  events: SettingsStint["events"],
): SettingsStint => ({ agent, startedAt, brief: { permissionLevel }, events });
const catalog = [
  {
    id: "model",
    name: "Model",
    currentValue: "default",
    options: [
      { value: "default", name: "Default" },
      { value: "local", name: "Local" },
      { value: "project", name: "Project" },
    ],
  },
];

test("settings use the latest matching work item stint and the latest permission from any agent", () => {
  const local = stint("codex", "2026-01-01", "ask", [
    event("model", "local"),
    event("speed", "fast"),
    event("reasoning_effort", "high"),
  ]);
  const recent = stint("other", "2026-01-02", "autonomous", [event("permissionLevel", "ask")]);
  const project = stint("codex", "2026-01-03", "autonomous", [event("model", "project")]);
  expect(nextStartSettings([local, recent], [project], "codex", "autonomous", catalog)).toEqual({
    permissionLevel: "ask",
    model: "local",
    speed: "fast",
    reasoning_effort: "high",
  });
});

test("settings fall back to project history, catalog default, or agent default", () => {
  const project = stint("codex", "2026-01-03", "autonomous", [event("model", "project")]);
  expect(nextStartSettings([], [project], "codex", "ask", catalog)).toEqual({
    permissionLevel: "ask",
    model: "project",
  });
  expect(nextStartSettings([], [], "codex", "ask", catalog)).toEqual({
    permissionLevel: "ask",
    model: "default",
  });
  expect(nextStartSettings([], [], "codex", "ask", undefined)).toEqual({ permissionLevel: "ask" });
  expect(nextStartSettings([project], [], "codex", "ask", undefined)).toEqual({
    permissionLevel: "autonomous",
    model: "project",
  });
});

test("removed remembered model falls back to the catalog default", () => {
  const old = stint("codex", "2026-01-03", "ask", [event("model", "removed")]);
  expect(nextStartSettings([old], [], "codex", "ask", catalog)).toEqual({
    permissionLevel: "ask",
    model: "default",
    modelFallback: "removed",
  });
});
