// SPDX-License-Identifier: Apache-2.0
import { foldStintLog, type Stint, type StintEvent } from "@stintwork/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PermissionPanel } from "../requests/PermissionPanel";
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
  render(
    <PermissionPanel
      stintId="s"
      request={request}
      agent="Codex"
      count={1}
      events={[tool, request]}
    />,
  );
  expect(screen.getByText("npm test")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints/s/permissions/request",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ optionId: "yes" }) }),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("shows an answer failure and permits retry", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: false,
      text: async () => JSON.stringify({ reason: "Denied by server" }),
    }),
  );
  render(
    <PermissionPanel
      stintId="s"
      request={request}
      agent="Codex"
      count={1}
      events={[tool, request]}
    />,
  );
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

test("the timeline link focuses the docked approval", async () => {
  render(
    <>
      <PendingPermissionStep stintId="s" request={request} tool={tool} agent="Codex" />
      <PermissionPanel
        stintId="s"
        request={request}
        agent="Codex"
        count={1}
        events={[tool, request]}
      />
    </>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Waiting for approval" }));
  expect(screen.getByRole("button", { name: "Approve" })).toHaveFocus();
});

test.each(["focused", "dialog", "reconnecting"] as const)(
  "panel does not steal focus when %s",
  (condition) => {
    const control = document.createElement("button");
    document.body.appendChild(control);
    control.focus();
    const dialog = document.createElement("div");
    if (condition === "dialog") {
      dialog.setAttribute("role", "dialog");
      document.body.appendChild(dialog);
    }
    const view = render(
      <PermissionPanel
        stintId="s"
        request={{ ...request, binding: condition === "reconnecting" ? "reconnecting" : "live" }}
        agent="Codex"
        count={1}
        events={[]}
      />,
    );
    expect(control).toHaveFocus();
    if (condition === "reconnecting")
      expect(screen.getByRole("button", { name: "Approve" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    view.unmount();
    control.remove();
    dialog.remove();
  },
);
