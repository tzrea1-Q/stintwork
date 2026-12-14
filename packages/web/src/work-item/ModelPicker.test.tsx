// SPDX-License-Identifier: Apache-2.0
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { codexProfile, claudeProfile } from "../../../agents/src/profiles";
import { ModelPicker, PermissionMenu } from "./ModelPicker";

const options = [
  {
    id: "model",
    name: "Model",
    category: "model",
    currentValue: "a",
    options: [
      { value: "a", name: "Alpha" },
      { value: "b", name: "Beta" },
    ],
  },
  {
    id: "thoughts",
    name: "Effort",
    category: "thought_level",
    currentValue: "low",
    options: [
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ],
  },
  {
    id: "fast-mode",
    name: "Speed",
    currentValue: "off",
    options: [
      { value: "off", name: "Off" },
      { value: "on", name: "On" },
    ],
  },
];
afterEach(() => {
  localStorage.removeItem("stintwork.modelPicker");
  vi.restoreAllMocks();
});

test("browsing another agent leaves the choice unchanged and an old probed catalog is not refreshed", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        agents: {
          codex: { options, effortsByModel: {}, probedAt: "2020-01-01T00:00:00.000Z" },
          claude: { options, effortsByModel: {}, probedAt: "2020-01-01T00:00:00.000Z" },
        },
      }),
    ),
  );
  const onChange = vi.fn();
  render(
    <ModelPicker
      agents={[codexProfile, claudeProfile]}
      value={{ agent: "codex", permissionLevel: "ask" }}
      onChange={onChange}
    />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Model" }));
  await screen.findByRole("option", { name: /Alpha/ });
  await user.click(screen.getByRole("button", { name: "Claude Code" }));
  expect(onChange).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  await user.click(screen.getByRole("option", { name: /Beta/ }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ agent: "claude", model: "b" }));
});

test("an unprobed cached catalog loads quietly", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (_input, init) =>
        new Response(
          JSON.stringify(
            init?.method === "POST"
              ? { catalog: { options, effortsByModel: {} } }
              : { agents: { codex: { options, effortsByModel: {} } } },
          ),
        ),
    );
  render(
    <ModelPicker
      agents={[codexProfile]}
      value={{ agent: "codex", permissionLevel: "ask" }}
      onChange={vi.fn()}
    />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Model" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([, init]) => init?.method === "POST" && JSON.parse(String(init.body)).quiet === true,
      ),
    ).toBe(true),
  );
  expect(screen.queryByText("Loading models…")).not.toBeInTheDocument();
});

test("search, model and effort choices, speed, permission and favourites", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (_input, init) =>
      new Response(
        JSON.stringify(
          init?.method === "POST"
            ? { catalog: { options, effortsByModel: {} } }
            : { agents: { codex: { options, effortsByModel: {} } } },
        ),
      ),
  );
  function Picker() {
    const [choice, setChoice] = useState<{
      agent: string;
      model?: string;
      reasoning_effort?: string;
      speed?: string;
      permissionLevel: "ask" | "edit-freely" | "autonomous";
    }>({ agent: "codex", permissionLevel: "ask" });
    return (
      <>
        <ModelPicker agents={[codexProfile, claudeProfile]} value={choice} onChange={setChoice} />
        <PermissionMenu
          value={choice.permissionLevel}
          onChange={(permissionLevel) => setChoice({ ...choice, permissionLevel })}
        />
      </>
    );
  }
  render(<Picker />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Permission level" }));
  await user.click(screen.getByRole("menuitemradio", { name: /Autonomous/ }));
  expect(screen.getByRole("button", { name: "Permission level" })).toHaveTextContent("Autonomous");
  await user.click(screen.getByRole("button", { name: "Model" }));
  const search = screen.getByRole("searchbox", { name: "Search models" });
  await waitFor(() => expect(screen.getByRole("option", { name: /Alpha/ })).toBeVisible());
  await user.type(search, "Beta");
  expect(screen.queryByRole("option", { name: /Alpha/ })).toBeNull();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("Beta");
  expect(screen.getByRole("radio", { name: "Low" })).toHaveFocus();
  await user.click(screen.getByRole("radio", { name: "High" }));
  await user.click(screen.getByRole("radio", { name: "Fast" }));
  expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("High");
  const list = screen.getByRole("listbox", { name: "Model" });
  await user.click(within(list).getByRole("button", { name: "Add to favourites" }));
  expect(JSON.parse(localStorage.getItem("stintwork.modelPicker") ?? "{}").favourites).toHaveLength(
    1,
  );
  await user.clear(search);
  await user.keyboard("{ArrowDown}");
  expect(search).toHaveFocus();
  expect(search).toHaveAttribute("aria-activedescendant", "model-option-1");
  await user.keyboard("{ArrowDown}");
  expect(search).toHaveAttribute("aria-activedescendant", "model-option-1");
  await user.click(screen.getByRole("button", { name: "Favourites" }));
  expect(screen.getByRole("option", { name: /Beta/ })).toBeVisible();
  expect(screen.queryByRole("option", { name: /Alpha/ })).toBeNull();
  await user.keyboard("{Escape}");
});

test("other agents remain disabled in a stint", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ agents: {} })));
  render(
    <ModelPicker
      agents={[codexProfile, claudeProfile]}
      value={{ agent: "codex", permissionLevel: "ask" }}
      fixedAgent
      onChange={vi.fn()}
      advertised={options}
    />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Model" }));
  expect(screen.getByRole("button", { name: claudeProfile.displayName })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test.each(["throws", "missing response"])(
  "a catalog fetch that %s does not break the picker",
  async (failure) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      if (failure === "throws") throw new Error("Network unavailable");
      return undefined as unknown as Promise<Response>;
    });
    render(
      <ModelPicker
        agents={[codexProfile]}
        value={{ agent: "codex", permissionLevel: "ask" }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Model" })).toBeEnabled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Model" }));
    expect(screen.getByRole("searchbox", { name: "Search models" })).toBeVisible();
    expect(
      await screen.findByText("Could not load models. Check the agent and retry."),
    ).toBeVisible();
  },
);

test("shows the download size and asks before loading an uncached agent", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    if (!init?.method) return new Response(JSON.stringify({ agents: {} }));
    return JSON.parse(String(init.body)).confirm
      ? new Response(JSON.stringify({ catalog: { options, effortsByModel: {} } }))
      : new Response(
          JSON.stringify({
            code: "download-required",
            download: { downloadBytes: 136 * 1024 * 1024 },
          }),
          { status: 409 },
        );
  });
  render(
    <ModelPicker
      agents={[codexProfile]}
      value={{ agent: "codex", permissionLevel: "ask" }}
      onChange={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Model" }));
  expect(await screen.findByText(/136 MB/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Load models" }));
  await waitFor(() => expect(screen.getByRole("option", { name: /Alpha/ })).toBeVisible());
  expect(
    fetcher.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([, init]) => JSON.parse(String(init?.body)).confirm),
  ).toEqual([false, true]);
});
