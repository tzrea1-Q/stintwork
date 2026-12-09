// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createModelCatalog } from "./model-catalog.js";

test("persists only advertised options and model-specific effort, and tolerates corruption", () => {
  const directory = mkdtempSync(join(tmpdir(), "stintwork-models-"));
  const path = join(directory, "catalog.json");
  try {
    const catalog = createModelCatalog(path);
    const options = [
      {
        id: "vendor-model",
        category: "model",
        name: "Model",
        currentValue: "one",
        options: [
          { value: "one", name: "One", description: "First" },
          { value: "two", name: "Two" },
        ],
      },
      {
        id: "vendor-effort",
        category: "thought_level",
        name: "Effort",
        currentValue: "low",
        options: [{ value: "low", name: "Low" }],
      },
    ];
    catalog.record("codex", {
      type: "other",
      kind: "config_option_update",
      update: { configOptions: options, secret: "never persist" },
    });
    catalog.record("codex", {
      type: "other",
      kind: "config_option_update",
      update: { configOptions: [{ ...options[0], currentValue: "two" }, options[1]] },
    });
    expect(createModelCatalog(path).entries.codex.options[0].currentValue).toBe("one");
    catalog.record("codex", {
      type: "other",
      kind: "model_options_probe",
      update: {
        model: "two",
        configOptions: [options[0], { ...options[1], options: [{ value: "high", name: "High" }] }],
      },
    });
    const loaded = createModelCatalog(path).entries.codex;
    expect(loaded.options[0].options[0].description).toBe("First");
    expect(loaded.effortsByModel.one.options[0].value).toBe("low");
    expect(loaded.effortsByModel.two.options[0].value).toBe("high");
    expect(JSON.stringify(loaded)).not.toContain("never persist");
    writeFileSync(path, "{broken");
    expect(createModelCatalog(path).entries).toEqual({});
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
