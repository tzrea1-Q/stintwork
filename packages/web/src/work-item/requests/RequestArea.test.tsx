// SPDX-License-Identifier: Apache-2.0

import { questionsFromSchema } from "@stintwork/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Board } from "../../Board";
import { LanguageProvider } from "../../i18n/language";
import { claudePlan } from "../../plan-test-fixtures";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";

test.each(["question", "plan"] as const)(
  "%s dock is bounded from the drawer through the request scroller",
  (kind) => {
    const schema = {
      type: "object",
      required: ["answer"],
      properties: { answer: { type: "string", title: "Answer", enum: ["Yes", "No"] } },
    };
    const question = {
      type: "question_request" as const,
      requestId: "question",
      message: "Choose",
      schema,
      questions: questionsFromSchema(schema),
    };
    const active = {
      ...recoveryStint("resumed"),
      waiting: true,
      events: [kind === "question" ? question : claudePlan],
    };
    const snapshot = recoverySnapshot(active);
    snapshot.workItems[0].hasCloseStageProgress = true;
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null })),
      );
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={snapshot} />);
    const area = screen.getByRole("region", { name: "Requests" });
    const footer = area.closest<HTMLElement>(".drawer-footer");
    const drawer = footer?.closest<HTMLElement>("main.work-item-drawer");
    const dock = within(area).getByRole("region", { name: "Your attention" });
    const attachment = dock.closest<HTMLElement>('[data-slot="composer-banner-attachment"]');
    expect(drawer).toHaveClass("flex", "flex-col", "min-h-0", "overflow-hidden");
    expect(footer).toHaveClass("flex", "flex-col", "min-h-0", "overflow-hidden");
    expect(area.parentElement).toHaveClass("flex", "flex-col", "min-h-0", "flex-1");
    expect(area.parentElement?.parentElement).toHaveClass("flex", "flex-col", "min-h-0", "flex-1");
    expect(area).toHaveClass("flex-1", "min-h-0", "overflow-y-auto");
    expect(area.firstElementChild).toHaveClass("shrink-0");
    if (kind === "question") {
      expect(attachment).toHaveClass("shrink-0");
      expect(attachment).toHaveClass("min-h-0", "max-h-full", "mb-0");
      expect(dock.closest("[data-composer-banner-surface]")).toHaveClass("min-h-0");
      expect(dock.querySelector("form")).toHaveClass("min-h-0", "flex-1");
    } else {
      expect(attachment).toHaveClass("flex-1");
    }
    expect(area.nextElementSibling).toHaveClass("shrink-0");
    expect(dock.querySelector("[data-request-scroll]")).not.toContainElement(
      dock.querySelector<HTMLElement>("[data-request-actions]"),
    );
    view.unmount();
    fetcher.mockRestore();
    window.history.replaceState(null, "", "/");
  },
);

test("plan size is retained per request and new plans start expanded", async () => {
  const second = { ...claudePlan, requestId: "second-plan", toolCallId: "second-tool" };
  const active = { ...recoveryStint("resumed"), waiting: true, events: [claudePlan, second] };
  const snapshot = recoverySnapshot(active);
  snapshot.workItems[0].hasCloseStageProgress = true;
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  const first = within(area).getByRole("button", { name: "Collapse plan" });
  expect(first).toHaveAttribute("aria-expanded", "true");
  expect(area).toHaveClass("overflow-y-auto");
  await userEvent.click(first);
  expect(within(area).getByRole("button", { name: "Expand plan" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(area).toHaveClass("overflow-y-auto");
  expect(area.querySelector("[data-composer-banner-surface]")).toBeTruthy();
  await userEvent.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByRole("button", { name: "Collapse plan" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await userEvent.click(within(area).getByRole("button", { name: "Previous request" }));
  expect(within(area).getByRole("button", { name: "Expand plan" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  view.unmount();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

test("plan revisions stay with the selected request and leave the reply draft intact", async () => {
  const active = {
    ...recoveryStint("resumed"),
    events: [claudePlan, { ...claudePlan, requestId: "second" }],
  };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={recoverySnapshot(active)} />);
  const reply = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.type(reply, "Reply draft");
  const dock = within(screen.getByRole("region", { name: "Your attention" }));
  const revise = async () => {
    await user.click(dock.getByRole("button", { name: "Revise" }));
    return dock.getByRole("textbox");
  };
  await user.type(await revise(), "First plan");
  await user.click(dock.getByRole("button", { name: "Next request" }));
  expect(await revise()).toHaveValue("");
  await user.click(dock.getByRole("button", { name: "Previous request" }));
  expect(await revise()).toHaveValue("First plan");
  expect(reply).toHaveValue("Reply draft");
  view.unmount();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

test("opening the stage card replaces the permission actions and allows returning to them", async () => {
  const active = {
    ...recoveryStint("resumed"),
    waiting: true,
    events: [recoveryPermission("live")],
  };
  const snapshot = recoverySnapshot(active);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        JSON.stringify({ proposals: [], blockers: ["permission-pending"], unresolved: null }),
      ),
    );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  expect(within(area).getByRole("region", { name: "Your attention" })).toBeVisible();
  expect(within(area).queryByRole("button", { name: /Do gate/ })).toBeNull();
  await userEvent.click(within(area).getByRole("button", { name: "Next request" }));
  expect(area.querySelectorAll("[data-request-actions]")).toHaveLength(1);
  expect(within(area).queryByRole("button", { name: /^Approve$/ })).toBeNull();
  await userEvent.setup().click(within(area).getByRole("button", { name: "Previous request" }));
  expect(within(area).getByRole("button", { name: /^Approve$/ })).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test.each(["en", "zh-CN"] as const)(
  "%s composer distinguishes a plan from a permission",
  (language) => {
    localStorage.setItem("stintwork.language", language);
    const active = { ...recoveryStint("resumed"), waiting: false, events: [claudePlan] };
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(
      <LanguageProvider>
        <Board snapshot={recoverySnapshot(active)} />
      </LanguageProvider>,
    );
    const reply = screen.getByRole("textbox", {
      name: language === "en" ? "Reply to the agent" : "回复 Agent",
    });
    expect(reply).toHaveAttribute(
      "placeholder",
      language === "en"
        ? "Answer the request above; replies are queued until then"
        : "请先处理上方的请求；回复将在处理后发送",
    );
    view.rerender(
      <LanguageProvider>
        <Board snapshot={recoverySnapshot({ ...active, events: [recoveryPermission("live")] })} />
      </LanguageProvider>,
    );
    expect(reply).toHaveAttribute(
      "placeholder",
      language === "en"
        ? "Send a message to decline and redirect Codex"
        : "发送消息以拒绝并让 Codex 改做别的",
    );
    const schema = {
      type: "object",
      properties: { answer: { type: "string", title: "Answer" } },
      required: ["answer"],
    };
    view.rerender(
      <LanguageProvider>
        <Board
          snapshot={recoverySnapshot({
            ...active,
            events: [
              {
                type: "question_request",
                requestId: "question",
                message: "Question",
                schema,
                questions: questionsFromSchema(schema),
              },
            ],
          })}
        />
      </LanguageProvider>,
    );
    expect(reply).toHaveAttribute(
      "placeholder",
      language === "en"
        ? "Answer the request above; replies are queued until then"
        : "请先处理上方的请求；回复将在处理后发送",
    );
    view.unmount();
    localStorage.removeItem("stintwork.language");
    window.history.replaceState(null, "", "/");
  },
);

test.each([
  ["KeyA", "yes"],
  ["KeyD", "no"],
])("%s answers a timeline permission from the composer", async (code, optionId) => {
  const request = recoveryPermission("live");
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(
    <Board snapshot={recoverySnapshot({ ...recoveryStint("resumed"), events: [request] })} />,
  );
  const composer = screen.getByRole("textbox", { name: "Reply to the agent" });
  composer.focus();
  fireEvent.keyDown(composer, { altKey: true, code });
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("/permissions/"),
      expect.objectContaining({ body: expect.stringContaining(`"optionId":"${optionId}"`) }),
    ),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("keyboard shortcuts wait for the oldest permission before answering the next", async () => {
  const first = recoveryPermission("live");
  const second = { ...first, requestId: "second", logicalRequestId: "second" };
  const active = { ...recoveryStint("resumed"), waiting: false, events: [first, second] };
  let resolveFirst!: (response: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation((url) =>
    String(url).includes("/permissions/")
      ? String(url).endsWith("/second")
        ? Promise.resolve(new Response("{}"))
        : new Promise((resolve) => {
            resolveFirst = resolve;
          })
      : Promise.resolve(new Response("{}")),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(active)} />);
  const composer = screen.getByRole("textbox", { name: "Reply to the agent" });
  fireEvent.keyDown(composer, { altKey: true, code: "KeyA" });
  expect(screen.getByRole("button", { name: "Decline" })).toBeDisabled();
  fireEvent.keyDown(composer, { altKey: true, code: "KeyD" });
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/permissions/"))).toHaveLength(
    1,
  );
  resolveFirst(new Response("{}"));
  await waitFor(() => expect(composer).toHaveFocus());
  const delivery = {
    type: "permission_delivery" as const,
    requestId: first.requestId,
    attemptId: first.attemptId,
    outcome: "written" as const,
  };
  view.rerender(
    <Board snapshot={recoverySnapshot({ ...active, events: [first, delivery, second] })} />,
  );
  fireEvent.keyDown(composer, { altKey: true, code: "KeyD" });
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("/permissions/second"),
      expect.objectContaining({ body: expect.stringContaining('"optionId":"no"') }),
    ),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("a permission is answered in the dock and leaves one decision in the conversation", () => {
  const request = recoveryPermission("live");
  const active = { ...recoveryStint("resumed"), waiting: false, events: [request] };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(active)} />);
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const area = screen.getByRole("region", { name: "Requests" });
  const timelineRequest = conversation.querySelector("[data-permission-id]");
  expect(timelineRequest).toHaveAttribute("aria-label", "Codex");
  expect(timelineRequest).toHaveTextContent("Waiting for approval");
  expect(within(conversation).queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
  expect(within(area).getByRole("button", { name: "Approve" })).toBeVisible();
  const answered = {
    ...active,
    events: [
      ...active.events,
      {
        type: "permission" as const,
        requestId: request.requestId,
        attemptId: request.attemptId,
        toolCallId: request.toolCallId,
        title: request.title,
        kind: request.kind,
        automatic: false,
        decision: { outcome: "selected" as const, optionId: "yes", kind: "allow_once" },
      },
      {
        type: "permission_delivery" as const,
        requestId: request.requestId,
        attemptId: request.attemptId,
        outcome: "written" as const,
      },
    ],
  };
  view.rerender(<Board snapshot={recoverySnapshot(answered)} />);
  expect(within(conversation).getByText(/Allow once.*You/)).toHaveAccessibleDescription(
    "Proceed 原文",
  );
  expect(within(conversation).getByText(/Allow once.*You/)).toBeVisible();
  expect(within(conversation).queryByRole("button", { name: "Approve" })).toBeNull();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("a new permission focuses the timeline action only with an empty unfocused reply", async () => {
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [] };
  const snapshot = recoverySnapshot(stint);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  (document.activeElement as HTMLElement).blur();
  const updated = structuredClone(snapshot);
  updated.workItems[0].activeStint?.events.push(recoveryPermission("live"));
  view.rerender(<Board snapshot={updated} />);
  const approve = screen.getByRole("button", { name: "Approve" });
  await waitFor(() => expect(approve).toHaveFocus());
  expect(approve).toHaveAttribute("aria-keyshortcuts", "Alt+A");
  expect(screen.getByRole("button", { name: "Decline" })).toHaveAttribute(
    "aria-keyshortcuts",
    "Alt+D",
  );
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test.each(["focused empty", "unfocused draft"])(
  "permission arrival preserves %s composer",
  async (state) => {
    const stint = { ...recoveryStint("resumed"), waiting: false, events: [] };
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={recoverySnapshot(stint)} />);
    const reply = screen.getByRole("textbox", { name: "Reply to the agent" });
    await userEvent.click(reply);
    if (state === "unfocused draft") {
      await userEvent.type(reply, "draft");
      screen.getByRole("button", { name: "Model" }).focus();
    }
    const focused = document.activeElement;
    view.rerender(
      <Board snapshot={recoverySnapshot({ ...stint, events: [recoveryPermission("live")] })} />,
    );
    expect(focused).toHaveFocus();
    expect(reply).toHaveValue(state === "unfocused draft" ? "draft" : "");
    view.unmount();
    window.history.replaceState(null, "", "/");
  },
);

test("a conversation without a stint changes the work item permission with the keyboard", async () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [];
  snapshot.workItems[0].permissionLevel = "ask";
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  expect(screen.getByText("Replies open once a stint starts.")).toBeVisible();
  const button = await screen.findByRole("button", { name: "Permission level" });
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByText("Ask before changes and commands.")).toBeVisible();
  await userEvent.click(screen.getByRole("menuitemradio", { name: /Autonomous/ }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      "/api/work-items/recovery/permission-level",
      expect.objectContaining({ body: '{"permissionLevel":"autonomous"}' }),
    ),
  );
  await waitFor(() => expect(button).toHaveFocus());
  await waitFor(() => expect(button).toHaveTextContent("Autonomous"));
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("idle model control shows the stage agent without loading the model catalog", async () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [];
  snapshot.agents = [];
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const model = screen.getByRole("button", { name: "Model" });
  expect(model).toBeDisabled();
  expect(model).toHaveTextContent("Codex");
  expect(model.querySelector("svg")).toBeInTheDocument();
  await waitFor(() => expect(fetcher).not.toHaveBeenCalledWith("/api/agents/models"));
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("a failed idle permission change keeps the previous choice visible", async () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [];
  snapshot.workItems[0].permissionLevel = "ask";
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 409 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const button = await screen.findByRole("button", { name: "Permission level" });
  await userEvent.click(button);
  await userEvent.click(screen.getByRole("menuitemradio", { name: /Autonomous/ }));
  expect(await screen.findByText("Could not send the action. Try again.")).toHaveAttribute(
    "role",
    "alert",
  );
  expect(button).toHaveTextContent("Ask");
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("the idle composer explains replies in Chinese", async () => {
  localStorage.setItem("stintwork.language", "zh-CN");
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [];
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  expect(await screen.findByText("Stint 开始后即可回复。")).toBeVisible();
  view.unmount();
  vi.restoreAllMocks();
  localStorage.removeItem("stintwork.language");
  window.history.replaceState(null, "", "/");
});

test("plan approval uses the applied stint permission level rather than a pending change", async () => {
  const stint = {
    ...recoveryStint("resumed"),
    brief: { ...recoveryStint().brief, permissionLevel: "ask" as const },
    events: [
      {
        type: "other" as const,
        kind: "settings_applied",
        update: { setting: "permissionLevel", value: "autonomous" },
      },
      {
        type: "other" as const,
        kind: "settings_requested",
        update: { setting: "permissionLevel", value: "ask" },
      },
      claudePlan,
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  const requests = await screen.findByRole("region", { name: "Requests" });
  const composer = screen.getByRole("group", { name: "Reply to the agent" });
  expect(requests).toHaveClass("min-h-0");
  expect(requests).toHaveClass("overflow-y-auto");
  expect(requests.firstElementChild).not.toHaveClass("overflow-y-auto");
  const plan = requests.querySelector("[data-plan-approval]");
  if (!plan) throw new Error("Missing plan approval");
  expect(within(requests).getByText(/Codex · Stint:/)).toBeVisible();
  const approve = within(requests).getByRole("button", { name: "Implement" });
  const decline = within(requests).getByRole("button", { name: "Revise" });
  const more = within(requests).getByRole("button", { name: "More" });
  expect(approve.compareDocumentPosition(decline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(decline.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(plan.querySelector("[data-request-scroll]")).not.toContainElement(
    plan.querySelector("[data-request-actions]"),
  );
  expect(requests.nextElementSibling).toHaveClass("shrink-0");
  expect(requests.nextElementSibling).toContainElement(composer);
  await userEvent.click(await screen.findByRole("button", { name: "Implement" }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("/plans/claude-plan"),
    expect.objectContaining({ body: expect.stringContaining('"optionId":"exit-plan-auto"') }),
  );
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

test("snapshot recovery block suppresses the composer's finishing and stop controls", async () => {
  const stint = { ...recoveryStint("resuming"), finishing: true, waiting: false, events: [] };
  const snapshot = recoverySnapshot(stint);
  snapshot.workItems[0].hasCloseStageProgress = true;
  snapshot.workItems[0].recoveryCleanupBlocked = true;
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        blockers: ["agent-working"],
        proposals: [],
        unresolved: null,
        recoveryCleanupReason: "Inspection failed",
      }),
    ),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  expect(
    await screen.findByText(/could not confirm that the previous agent processes/),
  ).toBeVisible();
  expect(screen.queryByText("Finishing…")).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop current turn" })).toBeNull();
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

test("navigates requests and keeps a failed permission actionable", async () => {
  const request = recoveryPermission("live");
  const stint = {
    ...recoveryStint("resumed"),
    waiting: true,
    events: [{ type: "message" as const, id: "question", text: "What next?" }, request],
  };
  const snapshot = recoverySnapshot(stint);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ reason: "Try again" }), { status: 409 }));
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  const row = document.querySelector<HTMLElement>("[data-permission-id]");
  if (!row) throw new Error("Missing permission row");
  expect(within(area).getByRole("button", { name: "Next request" })).toBeEnabled();
  expect(within(area).getByRole("status", { name: /1.*2/ })).toBeVisible();
  expect(within(area).getByRole("button", { name: "Previous request" })).toBeDisabled();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByRole("status", { name: /2.*2/ })).toBeVisible();
  expect(await within(area).findByText("Could not load stage requirements.")).toBeVisible();
  await user.click(within(area).getByRole("button", { name: "Previous request" }));
  const panel = document.querySelector<HTMLElement>("[data-permission-panel]");
  if (!panel) throw new Error("Missing permission panel");
  const dock = within(panel);
  await user.click(dock.getByRole("button", { name: "Approve" }));
  expect(await dock.findByRole("alert")).toHaveTextContent("Try again");
  expect(dock.getByRole("button", { name: "Approve" })).toBeEnabled();
  expect(screen.getByRole("textbox", { name: "Reply to the agent" })).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("Needs you opens the selected gate with a permission ahead of it", async () => {
  const request = recoveryPermission("live");
  const stint = {
    ...recoveryStint("resumed"),
    waiting: true,
    events: [{ type: "message" as const, id: "question", text: "What next?" }, request],
  };
  const snapshot = recoverySnapshot(stint);
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  expect(within(queue).getAllByRole("article")).toHaveLength(snapshot.attentionItems.length + 1);
  const waiting = within(queue).getByRole("heading", { name: "Approve and move to Review" });
  expect(waiting).toBeVisible();
  expect(within(queue).queryByText("Finish stint")).toBeNull();
  const waitingItem = waiting.closest("article");
  if (!waitingItem) throw new Error("Missing waiting item");
  await user.click(within(waitingItem).getByRole("button", { name: /Recovery/ }));
  const area = await screen.findByRole("region", { name: "Requests" });
  expect(screen.getByRole("region", { name: "Approve and move to Review" })).toBeVisible();
  expect(screen.getByText("Request 2 of 2")).toBeVisible();
  expect(within(area).queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getByRole("textbox", { name: "Reply to the agent" })).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("recovered permission stays visible and disabled until its live binding returns", async () => {
  const old = recoveryPermission("reconnecting");
  const active = { ...recoveryStint("resuming"), events: [old] };
  const snapshot = recoverySnapshot(active);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const dock = screen.getByRole("region", { name: "Requests" });
  expect(within(dock).getByRole("button", { name: "Approve" })).toBeVisible();
  const approve = screen.getByRole("button", { name: "Approve" });
  const decline = screen.getByRole("button", { name: "Decline" });
  expect(approve).toHaveAttribute("aria-disabled", "true");
  expect(decline).toHaveAttribute("aria-disabled", "true");
  await user.click(decline);
  approve.focus();
  await user.keyboard("{Enter}");
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/permissions/"))).toHaveLength(
    0,
  );
  snapshot.workItems[0].activeStint = { ...active, events: [old, recoveryPermission("live")] };
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  expect(within(dock).queryByText("Reconnecting permission request…")).toBeNull();
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).includes("/permissions/")),
    ).toHaveLength(1),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("opening a request returns an already open work item to its conversation", async () => {
  const stint = {
    ...recoveryStint("resumed"),
    waiting: true,
    events: [{ type: "message" as const, id: "question", text: "What next?" }],
  };
  const snapshot = recoverySnapshot(stint);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: "Work item details" }));
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /^Needs you/ });
  const waiting = within(queue)
    .getByRole("heading", { name: "Approve and move to Review" })
    .closest("article");
  if (!waiting) throw new Error("Missing waiting request");
  await user.click(within(waiting).getByRole("button", { name: /Recovery/ }));
  expect(await screen.findByRole("region", { name: "Conversation" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Reply to the agent" })).not.toHaveFocus();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("Needs you opens the close-stage request", async () => {
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null })),
  );
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  const close = within(queue)
    .getByRole("heading", { name: "Approve and move to Review" })
    .closest("article");
  if (!close) throw new Error("Missing close request");
  await user.click(within(close).getByRole("button", { name: /Recovery/ }));
  expect(await screen.findByRole("region", { name: "Approve and move to Review" })).toBeVisible();
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

test("saved failed close remains reachable from Needs you", async () => {
  const { summarizeStint } = await import("@stintwork/core");
  const failed = {
    ...recoveryStint("resumed"),
    status: "failed" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: null,
  };
  const snapshot = recoverySnapshot(failed);
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [summarizeStint(failed)];
  item.hasCloseStageProgress = true;
  const progress = {
    stage: item.stage,
    stintId: failed.id,
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "done" },
      { id: "checkpoint", status: "failed", error: "no-checkpoint" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("close-stage")
              ? { proposals: [], blockers: ["stint-not-ended"], unresolved: null, progress }
              : { stint: failed },
          ),
        ),
    );
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(await screen.findByRole("button", { name: /^Needs you [1-9]/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  const heading = await within(queue).findByRole("heading", { name: "Approve and move to Review" });
  const article = heading.closest("article");
  if (!article) throw new Error("Missing request");
  await user.click(within(article).getByRole("button", { name: /Recovery/ }));
  const card = await screen.findByRole("region", { name: "Approve and move to Review" });
  expect(await within(card).findByText(/ended without a checkpoint/)).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test.each([undefined, "previous-stint"])(
  "working stage shows saved close progress (recorded stint %s)",
  async (recordedStint) => {
    const stint = { ...recoveryStint("resumed"), waiting: false, finishing: false, events: [] };
    const snapshot = recoverySnapshot(stint);
    snapshot.workItems[0].hasCloseStageProgress = true;
    const progress = {
      ...(recordedStint ? { stage: snapshot.workItems[0].stage, stintId: recordedStint } : {}),
      decisions: {},
      unresolvedConfirmed: false,
      steps: [
        { id: "handoff", status: "done" },
        { id: "checkpoint", status: "failed", error: "no-checkpoint" },
        { id: "memory", status: "pending" },
        { id: "approval", status: "pending" },
      ],
    };
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            stage: snapshot.workItems[0].stage,
            proposals: [],
            blockers: ["agent-working"],
            unresolved: null,
            progress,
          }),
        ),
    );
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={snapshot} />);
    const card = await screen.findByRole("region", { name: "Approve and move to Review" });
    expect(within(card).getByText("The agent is working")).toBeVisible();
    expect(within(card).getByRole("button", { name: "Retry" })).toBeDisabled();
    expect(within(card).getByText(/ended without a checkpoint/)).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    window.history.replaceState(null, "", "/");
  },
);

test("current-stage progress is reachable when the originating stint is unavailable", async () => {
  const snapshot = recoverySnapshot();
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [];
  snapshot.workItems[0].hasCloseStageProgress = true;
  const progress = {
    stage: "do",
    stintId: "missing",
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "failed", error: "finish-failed" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          stage: "do",
          proposals: [],
          blockers: ["no-stage-stint"],
          unresolved: null,
          progress,
        }),
      ),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Review" });
  expect(within(card).getByText("Could not collect the handoff.")).toBeVisible();
  expect(within(card).getByRole("button", { name: "Retry" })).toBeDisabled();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("progress from a different stage does not create a close request", async () => {
  const { waitFor } = await import("@testing-library/react");
  const stint = { ...recoveryStint("resumed"), waiting: false, finishing: false, events: [] };
  const snapshot = recoverySnapshot(stint);
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          stage: "do",
          proposals: [],
          blockers: [],
          unresolved: null,
          progress: {
            stage: "spec",
            stintId: stint.id,
            decisions: {},
            unresolvedConfirmed: false,
            steps: [],
          },
        }),
      ),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Approve and move to Review" })).toBeNull(),
  );
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/close-stage"))).toHaveLength(
    0,
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("question attaches above the persistent composer and submits from its footer", async () => {
  const { questionsFromSchema } = await import("@stintwork/core");
  const schema = {
    type: "object",
    required: ["choice"],
    properties: { choice: { type: "string", title: "Choose", enum: ["A", "B"] } },
  };
  const question = {
    type: "question_request" as const,
    requestId: "q",
    message: "Choose",
    schema,
    questions: questionsFromSchema(schema),
  };
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [question] };
  const snapshot = recoverySnapshot(stint);
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  const composer = screen.getByRole("group", { name: "Reply to the agent" });
  expect(area.querySelector("[data-composer-banner-surface=detached]")).not.toBeNull();
  expect(area.querySelector("[data-request-scroll]")).not.toContainElement(
    area.querySelector("[data-request-actions]"),
  );
  const body = area.querySelector<HTMLElement>("[data-request-scroll]");
  const actions = area.querySelector<HTMLElement>("[data-request-actions]");
  expect(body).toContainElement(within(area).getByRole("radio", { name: "A" }));
  expect(actions).toContainElement(within(area).getByRole("button", { name: "Submit" }));
  expect(body?.compareDocumentPosition(actions as HTMLElement) ?? 0).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(area.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(area).queryByRole("button", { name: "Next request" })).toBeNull();
  expect(within(composer).getByText("Codex")).toBeVisible();
  await user.click(within(composer).getByRole("button", { name: "Model" }));
  await user.click(screen.getByRole("button", { name: "Permission level" }));
  expect(screen.getByRole("menuitemradio", { name: /^Edit freely/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  await user.keyboard("{Escape}");
  expect(within(area).getByRole("button", { name: "Submit" })).toBeDisabled();
  expect(within(composer).getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  expect(within(composer).getByRole("textbox")).toHaveAttribute(
    "placeholder",
    "Answer the request above; replies are queued until then",
  );
  expect(within(area).queryByRole("textbox")).toBeNull();
  expect(within(area).getByRole("button", { name: "Decline" })).toBeVisible();
  await user.click(within(area).getByRole("radio", { name: "A" }));
  await user.click(within(area).getByRole("button", { name: "Submit" }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("/questions/q"),
    expect.objectContaining({ method: "POST" }),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("question Other uses the composer without overwriting a queued reply draft", async () => {
  const { questionsFromSchema } = await import("@stintwork/core");
  const schema = {
    type: "object",
    required: ["choice"],
    properties: {
      choice: {
        type: "string",
        title: "Choose",
        oneOf: [{ const: "A", title: "A" }, { const: "None of the above" }],
        _meta: { codex: { isOther: true } },
      },
      choice_note: { type: "string" },
    },
  };
  const question = {
    type: "question_request" as const,
    requestId: "other",
    message: "Choose",
    schema,
    questions: questionsFromSchema(schema),
  };
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [question] };
  const snapshot = recoverySnapshot(stint);
  sessionStorage.setItem(
    `stintwork.reply.${stint.id}`,
    JSON.stringify({ id: "draft", text: "queued draft" }),
  );
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  await user.click(within(area).getByRole("radio", { name: "Other" }));
  const input = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.type(input, "Custom answer");
  expect(input).toHaveValue("Custom answer");
  await user.click(screen.getByRole("button", { name: "Submit" }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("/questions/other"),
    expect.objectContaining({ body: JSON.stringify({ answers: { choice: "Custom answer" } }) }),
  );
  expect(JSON.parse(sessionStorage.getItem(`stintwork.reply.${stint.id}`) ?? "null").text).toBe(
    "queued draft",
  );
  view.unmount();
  fetcher.mockRestore();
  sessionStorage.removeItem(`stintwork.reply.${stint.id}`);
  window.history.replaceState(null, "", "/");
});

test("only the visible gate loads its preview before approval", async () => {
  const snapshot = recoverySnapshot({ ...recoveryStint("resumed"), waiting: true });
  const item = snapshot.workItems[0];
  snapshot.workItems = [
    item,
    ...Array.from({ length: 49 }, (_, index) => ({
      ...item,
      slug: `other-${index}`,
      activeStint: null,
      stints: [],
      hasCloseStageProgress: true,
    })),
  ];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async () => new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null })),
    );
  window.history.replaceState(null, "", `/?view=pipeline&item=${item.slug}`);
  const view = render(<Board snapshot={snapshot} />);
  const bar = await screen.findByRole("button", { name: /Do gate/ });
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/close-stage"))).toHaveLength(
    1,
  );
  await userEvent.setup().click(bar);
  await waitFor(() =>
    expect(
      fetcher.mock.calls
        .filter(([url]) => String(url).includes("/close-stage"))
        .map(([url]) => String(url)),
    ).toEqual([`/api/work-items/${item.slug}/close-stage`]),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("a question takes priority and switches to the gate without submitting", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null })),
  );
  const { questionsFromSchema, summarizeStint } = await import("@stintwork/core");
  const schema = {
    type: "object",
    required: ["choice"],
    properties: { choice: { type: "string", title: "Choose", enum: ["A", "B"] } },
  };
  const stint = {
    ...recoveryStint("resumed"),
    stage: "clarify",
    ticket: null,
    waiting: true,
    events: [
      {
        type: "question_request" as const,
        requestId: "q",
        message: "Choose",
        schema,
        questions: questionsFromSchema(schema),
      },
    ],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "clarify";
  item.column = "clarify";
  item.activeStint = stint;
  item.stints = [summarizeStint(stint)];
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const question = screen.getByRole("radio", { name: "A" });
  expect(question).toBeVisible();
  expect(screen.queryByRole("button", { name: "Approve and move to Spec" })).toBeNull();
  await userEvent.setup().click(screen.getByRole("button", { name: "Next request" }));
  const actions = screen
    .getByRole("button", { name: "Previous request" })
    .closest("[data-slot=composer-banner-actions]");
  expect(actions).toContainElement(
    await screen.findByRole("button", { name: "Approve and move to Spec" }),
  );
  expect(actions).toHaveTextContent("Request 2 of 2");
  expect(question).not.toBeInTheDocument();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("a question and pending plan keep Submit and Stop available together", async () => {
  const { questionsFromSchema } = await import("@stintwork/core");
  const schema = {
    type: "object",
    required: ["choice"],
    properties: { choice: { type: "string", title: "Choose", enum: ["A", "B"] } },
  };
  const question = {
    type: "question_request" as const,
    requestId: "q-plan",
    message: "Choose",
    schema,
    questions: questionsFromSchema(schema),
  };
  const plan = {
    ...recoveryPermission("live"),
    requestId: "plan",
    kind: "switch_mode" as const,
    details: JSON.stringify({ rawInput: { plan: "# Plan" } }),
  };
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [plan, question] };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  const composer = screen.getByRole("group", { name: "Reply to the agent" });
  const area = screen.getByRole("region", { name: "Requests" });
  expect(within(composer).getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByRole("button", { name: "Submit" })).toBeDisabled();
  expect(within(composer).getByRole("button", { name: "Stop current turn" })).toBeEnabled();
  await user.click(within(composer).getByRole("button", { name: "Stop current turn" }));
  expect(fetcher).toHaveBeenCalledWith(
    `/api/stints/${stint.id}/interrupt`,
    expect.objectContaining({ method: "POST" }),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("a handoff permission exposes secondary options and advances to the gate on success", async () => {
  const request = {
    ...recoveryPermission("live"),
    options: [
      { optionId: "yes", name: "Allow once", kind: "allow_once" as const },
      { optionId: "no", name: "Reject", kind: "reject_once" as const },
      { optionId: "always", name: "Always allow", kind: "allow_always" as const },
    ],
  };
  const stint = { ...recoveryStint("resumed"), finishing: true, waiting: false, events: [request] };
  const snapshot = recoverySnapshot(stint);
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const panel = document.querySelector<HTMLElement>("[data-permission-panel]");
  if (!panel) throw new Error("Missing handoff permission");
  expect(within(panel).getByRole("button", { name: "Approve" })).toBeEnabled();
  expect(within(panel).getByRole("button", { name: "Decline" })).toBeEnabled();
  expect(within(panel).getByRole("button", { name: "Always allow" })).toBeVisible();
  await user.click(within(panel).getByRole("button", { name: "Approve" }));
  expect(fetcher).toHaveBeenCalledWith(
    `/api/stints/${stint.id}/permissions/${request.requestId}`,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ optionId: "yes", attemptId: "current" }),
    }),
  );
  expect(screen.getByRole("textbox", { name: "Reply to the agent" })).toBeDisabled();
  // The answer stays visible in the panel until the snapshot settles the request.
  await waitFor(() => expect(within(panel).getByText(/Answered/)).toHaveTextContent(/Allow once/));
  expect(within(panel).queryByRole("button", { name: "Approve" })).toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("Needs you opens and focuses the selected permission in the timeline", async () => {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  const scroll = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", { value: scroll, configurable: true });
  const request = recoveryPermission("live");
  const stint = { ...recoveryStint("resumed"), events: [request] };
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  await user.click(within(queue).getByRole("button", { name: /Recovery 原文/ }));
  const row = document.querySelector<HTMLElement>("[data-permission-id]");
  if (!row) throw new Error("Missing permission row");
  expect(row.dataset.permissionKey).toBe(
    `permission:${JSON.stringify([stint.id, request.logicalRequestId])}`,
  );
  await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "nearest" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toHaveFocus());
  expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
  view.unmount();
  if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
  window.history.replaceState(null, "", "/");
});

test("permission arrival leaves the composer's draft and focus untouched", async () => {
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [] };
  const snapshot = recoverySnapshot(stint);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const reply = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.click(reply);
  await user.type(reply, "draft response");
  const updated = structuredClone(snapshot);
  if (!updated.workItems[0].activeStint) throw new Error("Missing active stint");
  updated.workItems[0].activeStint.events.push(recoveryPermission("live"));
  view.rerender(<Board snapshot={updated} />);
  await screen.findByRole("button", { name: "Approve" });
  expect(reply).toHaveFocus();
  expect(reply).toHaveValue("draft response");
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("board shows recovery and pending approval together", () => {
  const stint = { ...recoveryStint("resuming"), events: [recoveryPermission("reconnecting")] };
  window.history.replaceState(null, "", "/?view=pipeline");
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  const card = screen.getByRole("article", { name: /^recovery:/ });
  expect(within(card).getByText("Resuming stint…")).toBeVisible();
  expect(within(card).getByText("Waiting for approval")).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("timeline permission exposes the full command and tool fallback", async () => {
  const permission = {
    ...recoveryPermission("live"),
    title: "Short title",
    details: JSON.stringify({ rawInput: { command: "echo full command\nsecond line" } }),
  };
  const tool = {
    type: "tool_call" as const,
    toolCallId: permission.toolCallId,
    command: "tool fallback\nsecond line",
  };
  const stint = { ...recoveryStint("resumed"), waiting: false, events: [tool, permission] };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  const row = document.querySelector<HTMLElement>("[data-permission-id]");
  if (!row) throw new Error("Missing row");
  expect(row.querySelector("[title]")).toHaveAttribute("title", "echo full command\nsecond line");
  view.rerender(
    <Board
      snapshot={recoverySnapshot({ ...stint, events: [tool, { ...permission, details: "{}" }] })}
    />,
  );
  expect(row.querySelector("[title]")).toHaveAttribute("title", "tool fallback\nsecond line");
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("non-plan permissions are in the request dock", () => {
  const request = recoveryPermission("live");
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(
    <Board snapshot={recoverySnapshot({ ...recoveryStint("resumed"), events: [request] })} />,
  );
  const area = screen.getByRole("region", { name: "Requests" });
  expect(within(area).getByRole("button", { name: "Approve" })).toBeVisible();
  expect(within(area).queryByRole("status", { name: "Request 1 of 1" })).toBeNull();
  expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("a start-failed sequence shows one recovery banner", () => {
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.column = "implement";
  item.activeStint = null;
  item.sequence = { state: "paused", reason: "start-failed", ticket: 3, failure: "login-required" };
  item.nextStart = {
    workItem: item.slug,
    cause: { stage: "tickets", commit: "abc" },
    targetStage: "implement",
    ticket: 3,
    agent: "codex",
    settings: { permissionLevel: "ask" },
    startId: "start",
    state: "blocked",
    attempts: [],
    lastFailure: { code: "login-required" },
  };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  expect(area.querySelectorAll("[data-composer-banner-surface]")).toHaveLength(1);
  expect(within(area).getByText("Ticket 03 could not start.")).toBeVisible();
  expect(within(area).getByRole("button", { name: "Retry" })).toBeVisible();
  expect(within(area).queryByText("Ticket sequence paused")).toBeNull();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("a conflict fix recovery card starts after one source confirmation", async () => {
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "implement";
  item.column = "implement";
  item.activeStint = null;
  item.nextStart = {
    workItem: item.slug,
    cause: {
      stage: "implement",
      commit: "abc",
      mergeConflicts: { mainBranch: "main", mainCommit: "abc", paths: ["code.txt"] },
    },
    targetStage: "implement",
    kind: "fix",
    findingIds: [],
    agent: "codex",
    settings: { permissionLevel: "ask" },
    startId: "start",
    state: "blocked",
    attempts: [],
    lastFailure: { code: "agent-not-prepared" },
  };
  const preparation = {
    agent: "codex",
    source: "installed",
    reason: "compatible",
    phase: "selected",
    adapterVersion: "2.1.1",
  };
  let retries = 0;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).endsWith("/next-start/retry") && ++retries === 1)
      return new Response(JSON.stringify({ code: "agent-not-prepared", preparation }), {
        status: 409,
      });
    return new Response("{}", { status: 202 });
  });
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const user = userEvent.setup();
  const area = screen.getByRole("region", { name: "Requests" });
  await user.click(within(area).getByRole("button", { name: "Prepare and start" }));
  expect(await within(area).findByText(/2\.1\.1/)).toBeVisible();
  await user.click(within(area).getByRole("button", { name: "Prepare and start" }));
  expect(retries).toBe(2);
  const calls = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/next-start/retry"));
  expect(JSON.parse(calls[1][1]?.body as string)).toEqual({
    confirm: true,
    preparation,
  });
  expect(within(area).getByText(/Starting a fix/)).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("only a newly arriving permission takes idle focus", async () => {
  sessionStorage.clear();
  const stint = {
    ...recoveryStint("resumed"),
    waiting: false,
    events: [recoveryPermission("live")],
  };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(stint)} />);
  const approve = screen.getByRole("button", { name: "Approve" });
  expect(approve).not.toHaveFocus();
  view.unmount();

  const empty = { ...stint, events: [] };
  const live = render(<Board snapshot={recoverySnapshot(empty)} />);
  (document.activeElement as HTMLElement).blur();
  live.rerender(<Board snapshot={recoverySnapshot(stint)} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toHaveFocus());
  live.unmount();
  window.history.replaceState(null, "", "/");
});

test.each([true, false])(
  "conflict request continues and confirms discard (unresolved=%s)",
  async (unresolved) => {
    const snapshot = recoverySnapshot(recoveryStint("resumed"));
    const item = snapshot.workItems[0];
    item.activeStint = null;
    item.stints = item.stints.map((stint) => ({ ...stint, status: "failed" as const }));
    item.stage = "review";
    item.column = "review";
    item.conflictMerge = {
      mainBranch: "main",
      mainCommit: "a".repeat(40),
      unresolved: unresolved ? ["code.txt"] : [],
    };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ state: "starting" })));
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={snapshot} />);
    const region = screen.getByRole("region", { name: "Merge conflicts" });
    expect(
      within(region).getByText(
        unresolved ? "code.txt" : "All files are resolved, but the stint did not finish.",
      ),
    ).toBeVisible();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /Continue with/ }));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/work-items/recovery/conflict-merge/continue",
      expect.objectContaining({ method: "POST" }),
    );
    await user.click(within(region).getByRole("button", { name: "Discard this merge" }));
    const dialog = screen.getByRole("dialog", { name: "Discard this merge" });
    expect(within(dialog).getByText(/agent's work on the conflicts is lost/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Discard this merge" }));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/work-items/recovery/conflict-merge/discard",
      expect.objectContaining({ method: "POST" }),
    );
    view.unmount();
    fetcher.mockRestore();
    window.history.replaceState(null, "", "/");
  },
);

test("running review banner sits in an auto-pushed container without a minimum-height gap", () => {
  const active = { ...recoveryStint("resumed"), stage: "review", kind: "fix" as const };
  const snapshot = recoverySnapshot(active);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  item.column = "review";
  item.reviewRound = {
    phase: "fixing",
    automatic: false,
    mergeConflicts: { mainBranch: "main", files: ["code.txt"] },
  };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const region = screen.getByRole("region", { name: "Requests" });
  expect(region.firstElementChild).toHaveClass("mt-auto");
  expect(region.className).not.toContain("min-h-16");
  expect(within(region).getByText("Resolving 1 conflict with main · Codex")).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("restoring a missing worktree replaces the card and focuses the request area", async () => {
  const user = userEvent.setup();
  const snapshot = recoverySnapshot();
  snapshot.workItems[0].missingWorktree = { ownCommits: 2, behind: 0 };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const restore = screen.getByRole("button", { name: "Restore worktree" });
  await user.click(restore);
  const updated = structuredClone(snapshot);
  delete updated.workItems[0].missingWorktree;
  view.rerender(<Board snapshot={updated} />);
  expect(screen.queryByRole("button", { name: "Restore worktree" })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("region", { name: "Requests" })).toHaveFocus());
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
