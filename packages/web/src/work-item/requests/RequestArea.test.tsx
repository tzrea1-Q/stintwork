// SPDX-License-Identifier: Apache-2.0
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Board } from "../../Board";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";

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
  expect(within(area).getByText("Agent command 原文")).toBeVisible();
  expect(within(area).getByText("1 of 3")).toBeVisible();
  await user.click(within(area).getByRole("button", { name: /Proceed 原文/ }));
  expect(await within(area).findByRole("alert")).toHaveTextContent("Try again");
  expect(within(area).getByRole("button", { name: /Proceed 原文/ })).toBeEnabled();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByText("What next?")).toBeVisible();
  expect(within(area).getByRole("textbox", { name: "Reply to the agent" })).toBeVisible();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByRole("button", { name: "Finish stint" })).toBeDisabled();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("Needs you opens the selected reply with a permission ahead of it", async () => {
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
  await user.click(within(queue).getByRole("button", { name: /Waiting for your reply/ }));
  const area = await screen.findByRole("region", { name: "Requests" });
  expect(within(area).getByText("2 of 3")).toBeVisible();
  expect(within(area).getByText("What next?")).toBeVisible();
  expect(within(area).getByRole("textbox", { name: "Reply to the agent" })).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("recovered permission stays visible and disabled until its live binding returns", async () => {
  const old = recoveryPermission("reconnecting");
  const active = { ...recoveryStint("resuming"), events: [old] };
  const snapshot = recoverySnapshot(active);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  expect(within(area).getByRole("button", { name: /Proceed 原文/ })).toBeDisabled();
  snapshot.workItems[0].activeStint = { ...active, events: [old, recoveryPermission("live")] };
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  expect(within(area).getByRole("button", { name: /Proceed 原文/ })).toBeEnabled();
  view.unmount();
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
  await user.click(
    within(screen.getByRole("dialog", { name: /^Needs you/ })).getByRole("button", {
      name: /Waiting for your reply/,
    }),
  );
  expect(await screen.findByRole("region", { name: "Conversation" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Requests" })).toHaveTextContent("What next?");
  view.unmount();
  window.history.replaceState(null, "", "/");
});
