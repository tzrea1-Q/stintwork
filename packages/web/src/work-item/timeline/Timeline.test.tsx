// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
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
  expect(screen.getByText(/Model B/)).toBeVisible();
  expect(screen.getByText(/High/)).toBeVisible();
  expect(screen.getByText(/unknown/)).toBeVisible();
  for (const value of language === "en" ? ["Fast", "Ask", "Autonomous"] : ["快速", "问询", "自主"])
    expect(screen.getByText(value)).toBeVisible();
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
    expect(await screen.findByText(/Catalog model/)).toBeVisible();
  } finally {
    fetcher.mockRestore();
  }
});

test("finished work has one collapsed header with its time and accessible summary", () => {
  localStorage.setItem("stintwork.language", "en");
  const events = [
    { type: "conversation_state" as const, state: "working" as const, at: "2026-01-01T10:00:00Z" },
    {
      type: "tool_call" as const,
      toolCallId: "one",
      kind: "execute" as const,
      command: "echo one",
    },
    {
      type: "tool_call" as const,
      toolCallId: "two",
      kind: "execute" as const,
      command: "echo two",
    },
  ];
  const current = {
    ...recoveryStint("resumed"),
    events,
    status: "running" as const,
    waiting: false,
  };
  const view = render(
    <LanguageProvider>
      <Timeline stint={current} renderEvent={() => null} />
    </LanguageProvider>,
  );
  const liveToggle = screen.getByRole("button", { name: "Show this run’s 2 steps" });
  fireEvent.click(liveToggle);
  expect(liveToggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("button", { name: "echo two" })).toBeVisible();
  fireEvent.click(liveToggle);
  view.rerender(
    <LanguageProvider>
      <Timeline
        stint={{ ...current, status: "finished", endedAt: "2026-01-01T10:00:05Z" }}
        renderEvent={() => null}
      />
    </LanguageProvider>,
  );
  const header = screen.getByRole("button", { name: /Worked for 5 s/ });
  expect(header).toHaveAttribute("aria-expanded", "false");
  expect(header).toHaveAccessibleDescription("Ran 2 commands");
  expect(header.querySelector("time")).toHaveClass("ml-auto", "text-muted-foreground");
  expect(header.querySelector("time")).toHaveAttribute("datetime", "2026-01-01T10:00:05Z");
  fireEvent.click(header);
  fireEvent.click(screen.getByRole("button", { name: "Ran 2 commands" }));
  expect(screen.getByRole("button", { name: "echo one" })).toBeVisible();
  localStorage.removeItem("stintwork.language");
});

test.each([
  ["en", "Resolving a conflict with work that has merged since:"],
  ["zh-CN", "正在解决与此后已合并工作的冲突："],
] as const)("shows retry conflict and its files in %s", (language, label) => {
  localStorage.setItem("stintwork.language", language);
  render(
    <LanguageProvider>
      <Timeline
        stint={{
          ...recoveryStint(),
          retryConflict: { tip: "a".repeat(40), paths: ["shared.txt", "other.txt"] },
        }}
        renderEvent={() => null}
      />
    </LanguageProvider>,
  );
  expect(screen.getAllByText(label)).toHaveLength(1);
  fireEvent.click(screen.getByText(label));
  expect(screen.getByText("shared.txt")).toBeVisible();
  expect(screen.getByText("other.txt")).toBeVisible();
  localStorage.removeItem("stintwork.language");
});
