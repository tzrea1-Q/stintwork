// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import type { PermissionLevel } from "@stintwork/core";

export type Choice = {
  agent: string;
  model?: string;
  reasoning_effort?: string;
  speed?: string;
  permissionLevel: PermissionLevel;
};
const key = "stintwork.modelPicker";
function readPreferences(): { favourites: string[]; recent: Record<string, Partial<Choice>> } {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      saved &&
      typeof saved === "object" &&
      "favourites" in saved &&
      Array.isArray(saved.favourites) &&
      "recent" in saved &&
      saved.recent &&
      typeof saved.recent === "object" &&
      !Array.isArray(saved.recent)
    )
      return {
        favourites: saved.favourites.filter((item): item is string => typeof item === "string"),
        recent: saved.recent as Record<string, Partial<Choice>>,
      };
  } catch {
    /* Optional preference storage. */
  }
  return { favourites: [], recent: {} };
}
export function recentModelChoice(agent: string): Partial<Choice> {
  const saved = readPreferences().recent[agent];
  if (!saved || typeof saved !== "object") return {};
  return Object.fromEntries(
    (["model", "reasoning_effort", "speed"] as const).flatMap((setting) => {
      const value = saved[setting];
      return typeof value === "string" && value.trim() && value.length <= 200
        ? [[setting, value]]
        : [];
    }),
  );
}

export function useModelPreferences() {
  const [prefs, setPrefs] = useState(readPreferences);
  function save(updated: typeof prefs) {
    setPrefs(updated);
    try {
      localStorage.setItem(key, JSON.stringify(updated));
    } catch {}
  }
  function remember(next: Choice) {
    save({
      ...prefs,
      recent: {
        ...prefs.recent,
        [next.agent]: {
          ...(next.model ? { model: next.model } : {}),
          ...(next.reasoning_effort ? { reasoning_effort: next.reasoning_effort } : {}),
          ...(next.speed ? { speed: next.speed } : {}),
        },
      },
    });
  }
  function toggle(favourite: string) {
    save({
      ...prefs,
      favourites: prefs.favourites.includes(favourite)
        ? prefs.favourites.filter((entry) => entry !== favourite)
        : [...prefs.favourites, favourite],
    });
  }
  return { prefs, remember, toggle };
}
