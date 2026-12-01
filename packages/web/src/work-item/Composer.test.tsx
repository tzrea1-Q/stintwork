// SPDX-License-Identifier: Apache-2.0
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { recoveryStint } from "../recovery-test-fixtures";
import { Composer } from "./Composer";

test("composer explains work, sends a multiline reply and closes on finish", async () => {
  const user = userEvent.setup();
  const stint = { ...recoveryStint("resumed"), events: [], waiting: false };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const view = render(<Composer stint={stint} agent="Codex" />);
  expect(screen.getByText("The agent is working")).toBeVisible();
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
  expect(screen.getByText("Answer the permission request first")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Finish stint" })).toBeNull();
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
  render(<Composer stint={stint} agent="Codex" />);
  expect(screen.getByText("Replies are queued")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Finish stint" })).toBeNull();
  await user.type(screen.getByRole("textbox"), "Second{Enter}");
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  fetcher.mockRestore();
});
