// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { recoveryPermission, recoveryStint } from "../recovery-test-fixtures";
import { codexProfile } from "../../../agents/src/profiles";
import { Composer } from "./Composer";
import { PendingPermissionStep } from "./timeline/PendingPermissionStep";
import { LanguageProvider } from "../i18n/language";

test("blocked recovery hides finishing and stop controls", () => {
  const stint = { ...recoveryStint("resuming"), waiting: false, finishing: true };
  render(<Composer stint={stint} agent="Codex" recoveryBlocked />);
  expect(screen.queryByText("Finishing…")).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop current turn" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});

test("stop prevents duplicate clicks, retries after timeout, and guards the landed action", async () => {
  vi.useFakeTimers();
  try {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    const fetcher = vi.spyOn(globalThis, "fetch").mockReturnValue(pending);
    const stint = {
      ...recoveryStint("resumed"),
      events: [
        { type: "developer_message" as const, id: "q", text: "Later", delivery: "queued" as const },
      ],
      waiting: false,
    };
    const view = render(<Composer stint={stint} agent="Codex" />);
    fireEvent.click(screen.getByRole("button", { name: "Stop current turn" }));
    fireEvent.click(screen.getByRole("button", { name: "Stopping…" }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Sends after stop")).toBeVisible();
    expect(screen.queryByText("Replies are queued")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(10000));
    fireEvent.click(screen.getByRole("button", { name: "Retry stopping" }));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][1]?.headers).toEqual(fetcher.mock.calls[1][1]?.headers);
    await act(async () => resolve(new Response("{}", { status: 202 })));
    view.rerender(<Composer stint={{ ...stint, waiting: true }} agent="Codex" />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "next" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(fetcher).toHaveBeenCalledTimes(2);
    act(() => vi.advanceTimersByTime(500));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(fetcher).toHaveBeenCalledTimes(3);
    fetcher.mockRestore();
  } finally {
    vi.useRealTimers();
  }
});

test("Escape interrupts from the focused composer", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const stint = { ...recoveryStint("resumed"), events: [], waiting: false };
  render(<Composer stint={stint} agent="Codex" />);
  const input = screen.getByRole("textbox", { name: "Reply to the agent" });
  input.focus();
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      `/api/stints/${stint.id}/interrupt`,
      expect.objectContaining({ method: "POST" }),
    ),
  );
  fetcher.mockRestore();
});

test("a prevented key event in the reply box does not interrupt", () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const stint = { ...recoveryStint("resumed"), events: [], waiting: false };
  render(<Composer stint={stint} agent="Codex" />);
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  event.preventDefault();
  screen.getByRole("textbox", { name: "Reply to the agent" }).dispatchEvent(event);
  expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/interrupt"))).toBe(false);
  fetcher.mockRestore();
});

test.each(["picker", "permission"] as const)(
  "Escape in the open %s closes only that overlay without interrupting",
  async (overlay) => {
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ agents: {} }), { status: 200 }));
    const stint = { ...recoveryStint("resumed"), events: [], waiting: false };
    const user = userEvent.setup();
    render(<Composer stint={stint} agent="Codex" agents={[codexProfile]} />);
    if (overlay === "permission") {
      await user.click(screen.getByRole("button", { name: "Permission level" }));
      expect(screen.getByRole("menu")).toBeVisible();
    } else await user.click(screen.getByRole("button", { name: "Model" }));
    await user.keyboard("{Escape}");
    if (overlay === "permission") {
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Permission level" })).toHaveFocus();
    } else
      await waitFor(() =>
        expect(screen.queryByRole("searchbox", { name: "Search models" })).not.toBeInTheDocument(),
      );
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/interrupt"))).toBe(false);
    expect(screen.getByRole("button", { name: "Stop current turn" })).toBeVisible();
    fetcher.mockRestore();
  },
);

test("composer sends a multiline reply and closes on finish", async () => {
  const user = userEvent.setup();
  const stint = { ...recoveryStint("resumed"), events: [], waiting: false };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const view = render(<Composer stint={stint} agent="Codex" />);
  expect(screen.queryByText("The agent is working")).toBeNull();
  expect(screen.queryByRole("button", { name: "Finish stint" })).toBeNull();
  view.rerender(<Composer stint={{ ...stint, waiting: true }} agent="Codex" />);
  const input = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.type(input, "First{Shift>}{Enter}{/Shift}Second{Enter}");
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe(`/api/stints/${stint.id}/replies`);
  expect(JSON.parse(String(options?.body))).toMatchObject({
    id: expect.any(String),
    text: "First\nSecond",
  });
  view.rerender(<Composer stint={{ ...stint, waiting: true }} agent="Codex" mode="finish" />);
  await user.click(screen.getByRole("button", { name: "Finish stint" }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.getByText("Finishing…")).toBeVisible();
  fetcher.mockRestore();
});

test("permission blocks finish and an uncertain reply retains its id across remounts", async () => {
  const user = userEvent.setup();
  const stint = { ...recoveryStint("resumed"), events: [], waiting: true };
  const request = {
    type: "permission_request" as const,
    requestId: "p",
    toolCallId: "t",
    title: null,
    kind: null,
    automatic: false,
    options: [],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const view = render(<Composer stint={{ ...stint, events: [request] }} agent="Codex" />);
  expect(screen.getByPlaceholderText("Send a message to decline and redirect Codex")).toBeVisible();
  expect(screen.queryByText("Answer the permission request first")).toBeNull();
  expect(screen.queryByRole("button", { name: "Finish stint" })).toBeNull();
  view.rerender(<Composer stint={{ ...stint, events: [request] }} agent="Codex" mode="finish" />);
  expect(screen.getByRole("button", { name: "Finish stint" })).toBeDisabled();
  view.rerender(<Composer stint={stint} agent="Codex" />);
  await user.type(screen.getByRole("textbox"), "Reply{Enter}");
  await screen.findByRole("alert");
  const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  view.unmount();
  render(<Composer stint={stint} agent="Codex" />);
  expect(screen.getByRole("textbox")).toHaveValue("Reply");
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual(first);
  fetcher.mockRestore();
});

test("queued replies block finish while sending remains available", async () => {
  const user = userEvent.setup();
  const stint = {
    ...recoveryStint("resumed"),
    waiting: false,
    events: [
      { type: "developer_message" as const, id: "one", text: "First", delivery: "queued" as const },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const view = render(<Composer stint={stint} agent="Codex" />);
  expect(screen.queryByText("Replies are queued")).not.toBeInTheDocument();
  const queue = screen.getByRole("region", { name: "Queued messages" });
  expect(queue.closest("fieldset")).toBeNull();
  expect(screen.getByText("1 queued message")).toHaveAttribute("aria-live", "polite");
  expect(screen.getByText("First")).toHaveClass("border-dashed", "border-muted-foreground/40");
  view.rerender(<Composer stint={stint} agent="Codex" mode="finish" />);
  expect(screen.getByText("Replies are queued")).toBeVisible();
  view.rerender(<Composer stint={stint} agent="Codex" />);
  expect(screen.queryByRole("button", { name: "Finish stint" })).toBeNull();
  expect(screen.getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  await user.type(screen.getByRole("textbox"), "Second");
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  fetcher.mockRestore();
});

test("pending questions and permissions offer Stop", () => {
  const stint = { ...recoveryStint("resumed"), waiting: false };
  const question = {
    type: "question_request" as const,
    requestId: "q",
    message: "Choose",
    questions: [],
    schema: { type: "object", properties: {} },
  };
  const permission = {
    type: "permission_request" as const,
    requestId: "p",
    toolCallId: "t",
    title: null,
    kind: null,
    automatic: false,
    options: [],
  };
  const view = render(<Composer stint={{ ...stint, events: [question] }} agent="Codex" />);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
  view.unmount();
  const next = render(<Composer stint={{ ...stint, events: [permission] }} agent="Codex" />);
  expect(screen.getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  next.rerender(
    <Composer
      stint={{ ...stint, events: [permission, question] }}
      agent="Codex"
      question={{ form: "question", ready: false }}
    />,
  );
  expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  expect(screen.getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  next.unmount();
});

test("a pending permission keeps Stop and queues typed replies", async () => {
  const user = userEvent.setup();
  const permission = {
    type: "permission_request" as const,
    requestId: "p",
    toolCallId: "t",
    title: null,
    kind: null,
    automatic: false,
    options: [{ optionId: "no", name: "No", kind: "reject_once" as const }],
  };
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [permission] };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  render(<Composer stint={stint} agent="Codex" />);
  await user.type(screen.getByRole("textbox"), "Queued reply");
  expect(screen.getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("/replies"),
      expect.objectContaining({ method: "POST", body: expect.stringContaining("Queued reply") }),
    ),
  );
  fetcher.mockRestore();
});

for (const language of ["en", "zh-CN"] as const) {
  test(`composer settings are available and explain pending changes in ${language}`, async () => {
    const { LanguageProvider } = await import("../i18n/language");
    const { en } = await import("../i18n/en");
    const { zhCN } = await import("../i18n/zh-CN");
    const t = language === "en" ? en : zhCN;
    localStorage.setItem("stintwork.language", language);
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 202 }));
    const stint = {
      ...recoveryStint("resumed"),
      waiting: false,
      events: [
        {
          type: "other" as const,
          kind: "config_option_update",
          update: {
            configOptions: [
              {
                id: "model",
                name: "Model",
                currentValue: "a",
                options: [
                  { name: "A", value: "a" },
                  { name: "B", value: "b" },
                ],
              },
              {
                id: "reasoning_effort",
                name: "Effort",
                currentValue: "low",
                options: [{ name: "Low", value: "low" }],
              },
            ],
          },
        },
        {
          type: "other" as const,
          kind: "settings_requested",
          update: { setting: "permissionLevel", value: "ask" },
        },
      ],
    };
    const view = render(
      <LanguageProvider>
        <Composer stint={stint} agent="Codex" />
      </LanguageProvider>,
    );
    const permissionControl = screen.getByRole("button", {
      name: t.conversation.settingsPermission,
    });
    expect(permissionControl).toBeVisible();
    expect(permissionControl).toHaveClass("whitespace-nowrap");
    expect(permissionControl.querySelector("svg")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.stints.modelPicker.model }));
    expect(screen.getByRole("searchbox", { name: t.stints.modelPicker.search })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Low" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByTitle(t.conversation.settingsNextTurn)).toHaveTextContent(
      t.conversation.settingsNextTurn,
    );
    await userEvent.click(screen.getByRole("button", { name: t.conversation.settingsPermission }));
    for (const level of ["ask", "edit-freely", "autonomous"] as const) {
      const option = screen.getByRole("menuitemradio", {
        name: `${t.stints.permissionLevels[level]} ${t.stints.modelPicker.permissionDescriptions[level]}`,
      });
      expect(option).toBeVisible();
      expect(option.querySelector("svg")).toBeInTheDocument();
    }
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: new RegExp(t.stints.permissionLevels.autonomous) }),
    );
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        `/api/stints/${stint.id}/settings`,
        expect.objectContaining({
          body: JSON.stringify({ setting: "permissionLevel", value: "autonomous" }),
        }),
      ),
    );
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem("stintwork.language");
  });
}

test("permission levels have distinct icons and keep pending text accessible", async () => {
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [] };
  const view = render(<Composer stint={stint} agent="Codex" />);
  const permission = () => screen.getByRole("button", { name: "Permission level" });
  expect(permission().querySelector(".lucide-file-pen-line")).toBeInTheDocument();
  const requested = (value: string) => ({
    type: "other" as const,
    kind: "settings_requested",
    update: { setting: "permissionLevel", value },
  });
  view.rerender(<Composer stint={{ ...stint, events: [requested("ask")] }} agent="Codex" />);
  expect(permission().querySelector(".lucide-lock")).toBeInTheDocument();
  await userEvent.click(permission());
  expect(
    screen.getByRole("menuitemradio", { name: /^Ask / }).querySelector(".lucide-lock"),
  ).toBeInTheDocument();
  expect(
    screen
      .getByRole("menuitemradio", { name: /^Edit freely / })
      .querySelector(".lucide-file-pen-line"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("menuitemradio", { name: /^Autonomous / }).querySelector(".lucide-shield-off"),
  ).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(screen.getByTitle("Applies from the next turn.")).toHaveTextContent(
    "Applies from the next turn.",
  );
  view.rerender(<Composer stint={{ ...stint, events: [requested("autonomous")] }} agent="Codex" />);
  expect(permission().querySelector(".lucide-shield-off")).toBeInTheDocument();
  expect(permission().parentElement).toHaveClass("gap-2");
});

test("queued model remains selected in a refreshed stint snapshot", () => {
  const stint = {
    ...recoveryStint("resumed"),
    waiting: false,
    events: [
      {
        type: "other" as const,
        kind: "config_option_update",
        update: {
          configOptions: [
            {
              id: "model",
              name: "Model",
              currentValue: "a",
              options: [
                { value: "a", name: "Model A" },
                { value: "b", name: "Model B" },
              ],
            },
          ],
        },
      },
      {
        type: "other" as const,
        kind: "settings_requested",
        update: { setting: "model", value: "b" },
      },
    ],
  };
  render(<Composer stint={stint} agent="Codex" />);
  expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("Model B");
  expect(screen.getByText("Applies after this turn.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Model" })).toHaveAccessibleDescription(
    "Applies after this turn.",
  );
  expect(
    screen.getByRole("button", { name: "Model" }).querySelector("[data-pending-mark]"),
  ).toBeInTheDocument();
});

for (const language of ["en", "zh-CN"] as const) {
  test(`queued replies can be edited, cancelled and removed in ${language}`, async () => {
    const { LanguageProvider } = await import("../i18n/language");
    const { en } = await import("../i18n/en");
    const { zhCN } = await import("../i18n/zh-CN");
    const t = language === "en" ? en : zhCN;
    sessionStorage.removeItem("stintwork.reply.recovery-stint");
    localStorage.setItem("stintwork.language", language);
    const stint = {
      ...recoveryStint("resumed"),
      waiting: false,
      events: [
        { type: "developer_message" as const, id: "a", text: "First", delivery: "queued" as const },
        {
          type: "developer_message" as const,
          id: "b",
          text: "Second",
          delivery: "queued" as const,
        },
      ],
    };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 202 }));
    const user = userEvent.setup();
    const view = render(
      <LanguageProvider>
        <Composer stint={stint} agent="Codex" />
      </LanguageProvider>,
    );
    const input = screen.getByRole("textbox", { name: t.conversation.reply });
    await user.type(input, "Original draft");
    const edit = screen.getAllByRole("button", { name: t.conversation.editQueued });
    await user.click(edit[0]);
    expect(input).toHaveValue("First");
    expect(input).toHaveFocus();
    expect(screen.getByText("First", { selector: "p" })).toHaveClass("border-primary/60");
    screen.getByRole("button", { name: t.conversation.cancelQueuedEdit }).focus();
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("Original draft");
    await user.click(screen.getAllByRole("button", { name: t.conversation.editQueued })[0]);
    await user.clear(input);
    await user.type(input, "Discard{Escape}");
    expect(input).toHaveValue("Original draft");
    expect(fetcher).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole("button", { name: t.conversation.editQueued })[0]);
    await user.clear(input);
    await user.type(input, "Edited{Enter}");
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        `/api/stints/${stint.id}/replies/a`,
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ text: "Edited" }) }),
      ),
    );
    expect(input).toHaveValue("Original draft");
    await user.click(screen.getAllByRole("button", { name: t.conversation.removeQueued })[1]);
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        `/api/stints/${stint.id}/replies/b`,
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
    fetcher.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "reply-delivered" }), { status: 409 }),
    );
    await user.click(screen.getAllByRole("button", { name: t.conversation.editQueued })[0]);
    await user.clear(input);
    await user.type(input, "Too late{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(t.conversation.replyAlreadySent);
    expect(input).toHaveValue("Original draft");
    expect(screen.getByText("First")).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem("stintwork.language");
  });
}

test.each([
  ["en", "Send a message to decline and redirect Codex"],
  ["zh-CN", "发送消息以拒绝并让 Codex 改做别的"],
])("redirect placeholder in %s", (language, placeholder) => {
  localStorage.setItem("stintwork.language", language);
  const stint = { ...recoveryStint("resumed"), events: [recoveryPermission("live")] };
  const view = render(
    <LanguageProvider>
      <Composer stint={stint} agent="Codex" />
    </LanguageProvider>,
  );
  expect(screen.getByPlaceholderText(placeholder)).toBeVisible();
  view.unmount();
  localStorage.removeItem("stintwork.language");
});

test("declines before sending and shares the pending state with the row", async () => {
  sessionStorage.clear();
  let resolve!: (response: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation((url) =>
    String(url).includes("/permissions/")
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve(new Response("{}")),
  );
  const request = recoveryPermission("live");
  const stint = { ...recoveryStint("resumed"), events: [request], waiting: true };
  const view = render(
    <>
      <PendingPermissionStep stintId={stint.id} request={request} agent="Codex" />
      <Composer stint={stint} agent="Codex" />
    </>,
  );
  await userEvent.type(screen.getByRole("textbox"), "redirect{Enter}");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Answering…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).optionId).toBe("no");
  await act(async () => resolve(new Response("{}")));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(String(fetcher.mock.calls[1][0])).toMatch(/\/replies$/);
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).text).toBe("redirect");
  view.unmount();
  fetcher.mockRestore();
});

test("failed decline keeps the draft and does not send", async () => {
  sessionStorage.clear();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ reason: "Decline failed" }), { status: 409 }));
  const stint = {
    ...recoveryStint("resumed"),
    events: [recoveryPermission("live")],
    waiting: true,
  };
  const view = render(<Composer stint={stint} agent="Codex" />);
  await userEvent.type(screen.getByRole("textbox"), "redirect{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Decline failed");
  expect(screen.getByRole("textbox")).toHaveValue("redirect");
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
  fetcher.mockRestore();
});

test("reconnecting permission keeps normal reply behavior", async () => {
  sessionStorage.clear();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  const stint = {
    ...recoveryStint("resumed"),
    events: [recoveryPermission("reconnecting")],
    waiting: true,
  };
  const view = render(<Composer stint={stint} agent="Codex" />);
  expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "Reply to Codex…");
  await userEvent.type(screen.getByRole("textbox"), "reply{Enter}");
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect(String(fetcher.mock.calls[0][0])).toMatch(/\/replies$/);
  view.unmount();
  fetcher.mockRestore();
});

test("a failed reply can be retried without declining twice", async () => {
  sessionStorage.clear();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("{}"))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ reason: "Reply failed" }), { status: 409 }),
    )
    .mockResolvedValueOnce(new Response("{}"));
  const request = {
    ...recoveryPermission("live"),
    options: [{ optionId: "never", name: "Never", kind: "reject_always" as const }],
  };
  const stint = { ...recoveryStint("resumed"), events: [request], waiting: true };
  const view = render(<Composer stint={stint} agent="Codex" />);
  await userEvent.type(screen.getByRole("textbox"), "retry{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Reply failed");
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).optionId).toBe("never");
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(String(fetcher.mock.calls[2][0])).toMatch(/\/replies$/);
  view.unmount();
  fetcher.mockRestore();
});
