// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { LanguageProvider } from "../../i18n/language";
import { recoveryStint } from "../../recovery-test-fixtures";
import { Timeline } from "./Timeline";

test.each(["en", "zh-CN"] as const)("setting notices use picker labels in %s", (language) => {
  localStorage.setItem("stintwork.language", language);
  const events = [
    {
      type: "other" as const,
      kind: "config_option_update",
      update: {
        configOptions: [
          {
            id: "model",
            name: "Model",
            currentValue: "a",
            options: [{ value: "b", name: "Model B" }],
          },
          {
            id: "reasoning_effort",
            name: "Effort",
            currentValue: "high",
            options: [{ value: "high", name: "High" }],
          },
        ],
      },
    },
    ...[
      ["model", "b"],
      ["reasoning_effort", "high"],
      ["speed", "on"],
      ["permissionLevel", "ask"],
      ["model", "unknown"],
    ].flatMap(([setting, value]) => [
      { type: "other" as const, kind: "settings_requested", update: { setting, value } },
      { type: "other" as const, kind: "settings_applied", update: { setting, value } },
    ]),
    {
      type: "other" as const,
      kind: "settings_carried",
      update: { setting: "permissionLevel", value: "autonomous" },
    },
  ];
  render(
    <LanguageProvider>
      <Timeline stint={{ ...recoveryStint("resumed"), events }} renderEvent={() => null} />
    </LanguageProvider>,
  );
  expect(screen.getByText(/Model B ·/)).toBeVisible();
  expect(screen.getByText(/High ·/)).toBeVisible();
  expect(screen.getByText(/unknown ·/)).toBeVisible();
  for (const value of language === "en" ? ["Fast", "Ask", "Autonomous"] : ["快速", "问询", "自主"])
    expect(screen.getByText(new RegExp(`${value} ·`))).toBeVisible();
  localStorage.removeItem("stintwork.language");
});

test("setting notices use the saved catalog when the stint did not advertise a model", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        agents: {
          codex: {
            options: [
              {
                id: "model",
                name: "Model",
                currentValue: "x",
                options: [{ value: "x", name: "Catalog model" }],
              },
            ],
          },
        },
      }),
      { status: 200 },
    ),
  );
  const stint = {
    ...recoveryStint("resumed"),
    agent: "codex",
    events: [
      {
        type: "other" as const,
        kind: "settings_carried",
        update: { setting: "model", value: "x" },
      },
    ],
  };
  try {
    render(<Timeline stint={stint} renderEvent={() => null} />);
    expect(await screen.findByText(/Catalog model ·/)).toBeVisible();
  } finally {
    fetcher.mockRestore();
  }
});
