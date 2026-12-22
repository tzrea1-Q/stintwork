// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { chosenModelAgent, nextStartSettings, type SettingsStint } from "./next-start-settings.js";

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

test("the latest explicit model choice selects its agent; automatic defaults do not", () => {
  const automatic = stint("codex", "2026-01-01", "ask", [
    {
      ...event("model", "default"),
      kind: "settings_requested",
      update: { setting: "model", value: "default", source: "start" },
    },
  ]);
  const selected = stint("claude", "2026-01-02", "ask", [
    { ...event("model", "opus"), kind: "settings_requested" },
  ]);
  expect(chosenModelAgent([automatic])).toBeUndefined();
  expect(chosenModelAgent([automatic, selected])).toBe("claude");
  expect(chosenModelAgent([selected, { ...automatic, startedAt: "2026-01-03" }])).toBe("claude");
});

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

test("latest developer requests survive later stints and apply across agents", () => {
  const chosen = stint("codex", "2026-01-01", "ask", [
    { ...event("model", "local"), kind: "settings_requested" },
    { ...event("speed", "fast"), kind: "settings_requested" },
    { ...event("permissionLevel", "autonomous"), kind: "settings_requested" },
  ]);
  const later = stint("other", "2026-01-02", "ask", [
    { ...event("reasoning_effort", "high"), kind: "settings_requested" },
  ]);
  expect(nextStartSettings([chosen, later], [], "codex", "ask", catalog)).toEqual({
    permissionLevel: "autonomous",
    model: "local",
    speed: "fast",
    reasoning_effort: "high",
  });
});

test("a cancelled request remembers the current value", () => {
  const previous = stint("codex", "2026-01-01", "ask", [
    { ...event("model", "local"), kind: "settings_requested" },
    { ...event("model", "default"), kind: "settings_cancelled" },
  ]);
  expect(nextStartSettings([previous], [], "codex", "ask", catalog).model).toBe("default");
});

test("a recorded start fallback does not replace the developer's model choice", () => {
  const previous = stint("codex", "2026-01-01", "ask", [
    { ...event("model", "local"), kind: "settings_requested" },
  ]);
  const later = stint("codex", "2026-01-02", "ask", [
    {
      ...event("model", "default"),
      kind: "settings_requested",
      update: { setting: "model", value: "default", source: "start" },
    },
  ]);
  expect(nextStartSettings([previous, later], [], "codex", "ask", catalog).model).toBe("local");
});

test("choices on an earlier ticket override older choices on a later ticket for future starts", () => {
  const choices = (requestedAt: string, model: string, effort: string, permission: string) =>
    Object.entries({ model, reasoning_effort: effort, permissionLevel: permission }).map(
      ([setting, value]) => ({
        type: "other" as const,
        kind: "settings_requested",
        update: { setting, value, requestedAt },
      }),
    );
  const first = stint("codex", "2026-01-01", "ask", choices("2026-01-04", "local", "high", "ask"));
  const second = stint(
    "other",
    "2026-01-02",
    "autonomous",
    choices("2026-01-03", "project", "low", "autonomous"),
  );
  expect(chosenModelAgent([first, second])).toBe("codex");
  expect(nextStartSettings([second, first], [], "codex", "autonomous", catalog)).toEqual({
    model: "local",
    reasoning_effort: "high",
    permissionLevel: "ask",
  });
});
