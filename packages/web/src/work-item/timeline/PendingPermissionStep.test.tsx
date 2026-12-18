// SPDX-License-Identifier: Apache-2.0
import { foldStintLog, type Stint, type StintEvent } from "@stintwork/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PendingPermissionStep } from "./PendingPermissionStep";
import { Timeline } from "./Timeline";

const request: Extract<StintEvent, { type: "permission_request" }> = {
  type: "permission_request",
  requestId: "request",
  toolCallId: "tool",
  title: "Run",
  kind: "execute",
  automatic: false,
  options: [
    { optionId: "yes", name: "Yes", kind: "allow_once" },
    { optionId: "no", name: "No", kind: "reject_once" },
  ],
};
const tool: Extract<StintEvent, { type: "tool_call" }> = {
  type: "tool_call",
  toolCallId: "tool",
  kind: "execute",
  command: "npm test",
};
afterEach(() => vi.unstubAllGlobals());

test("approves the command with its allow-once option", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetcher);
  render(<PendingPermissionStep stintId="s" request={request} tool={tool} agent="Codex" />);
  expect(screen.getByText("npm test")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints/s/permissions/request",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ optionId: "yes" }) }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Answered");
});

test("shows an answer failure and permits retry", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: false,
      text: async () => JSON.stringify({ reason: "Denied by server" }),
    }),
  );
  render(<PendingPermissionStep stintId="s" request={request} tool={tool} agent="Codex" />);
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Denied by server");
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
});

test("answered permissions settle inside the tool entry", async () => {
  const stint = foldStintLog([
    {
      type: "started",
      at: "2026-10-09T10:00:00Z",
      stint: {
        id: "s",
        workItem: "w",
        stage: "implement",
        ticket: 1,
        agent: "codex",
        worktree: { path: "/work", branch: "b" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
      },
    },
    ...[
      tool,
      request,
      {
        type: "permission" as const,
        requestId: "request",
        toolCallId: "tool",
        title: "Run",
        kind: "execute" as const,
        automatic: false,
        decision: { outcome: "selected" as const, optionId: "yes", kind: "allow_once" as const },
      },
    ].map((event) => ({ type: "event" as const, at: "2026-10-09T10:00:01Z", event })),
  ]) as Stint;
  render(
    <Timeline
      stint={stint}
      renderEvent={(event) =>
        event.type === "permission_request" ? <span>Existing answered permission</span> : null
      }
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Show this run’s 1 step" }));
  await userEvent.click(screen.getByRole("button", { name: "npm test" }));
  expect(screen.getByText("Allow once · You")).toBeInTheDocument();
  expect(screen.queryByText("Existing answered permission")).toBeNull();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
});

test.each(["empty", "focused", "draft"] as const)(
  "scrolls on arrival and respects a %s composer",
  (mode) => {
    const composer = document.createElement("textarea");
    composer.dataset.composerReply = "";
    composer.value = mode === "draft" ? "draft" : "";
    document.body.appendChild(composer);
    if (mode === "focused") composer.focus();
    const scroll = vi.fn();
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      value: scroll,
      configurable: true,
    });
    const view = render(
      <PendingPermissionStep stintId="s" request={request} tool={tool} agent="Codex" arrived />,
    );
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    if (mode === "empty") expect(screen.getByRole("button", { name: "Approve" })).toHaveFocus();
    else expect(screen.getByRole("button", { name: "Approve" })).not.toHaveFocus();
    view.unmount();
    composer.remove();
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
  },
);

test.each(["initial", "reconnecting", "focused", "dialog"] as const)(
  "does not steal focus on %s",
  (condition) => {
    const composer = document.createElement("textarea");
    composer.dataset.composerReply = "";
    document.body.appendChild(composer);
    const control = document.createElement("button");
    document.body.appendChild(control);
    if (condition === "focused") control.focus();
    const dialog = document.createElement("div");
    if (condition === "dialog") {
      dialog.setAttribute("role", "dialog");
      dialog.dataset.state = "open";
      document.body.appendChild(dialog);
    }
    const view = render(
      <PendingPermissionStep
        stintId="s"
        request={{ ...request, binding: condition === "reconnecting" ? "reconnecting" : "live" }}
        tool={tool}
        agent="Codex"
        arrived={condition !== "initial"}
      />,
    );
    expect(screen.getByRole("button", { name: "Approve" })).not.toHaveFocus();
    if (condition === "reconnecting")
      expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    view.unmount();
    control.remove();
    composer.remove();
    dialog.remove();
  },
);
