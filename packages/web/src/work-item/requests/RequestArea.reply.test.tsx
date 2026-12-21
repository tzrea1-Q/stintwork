// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { replyDockFixture } from "../../../e2e/reply-dock.fixture";
import { en } from "../../i18n/en";
import type { DrawerState } from "../useDrawerState";
import { RequestArea } from "./RequestArea";

test("the waiting banner focuses the only composer and disappears on optimistic send", async () => {
  const { snapshot, stint } = replyDockFixture(false);
  const state = {
    item: snapshot.workItems[0],
    workflows: snapshot.workflows,
    workflow: snapshot.workflows.feature,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "tickets"),
    agents: [],
    t: en,
  } as unknown as DrawerState;
  const reply = vi.fn();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 200 }));
  const view = render(<RequestArea state={state} onOptimisticReply={reply} />);
  const input = screen.getByRole("textbox", { name: en.conversation.reply });
  expect(view.container.querySelectorAll("textarea")).toHaveLength(1);
  expect(input).toHaveFocus();
  expect(view.container.querySelector("[data-reply-panel]")).toContainElement(
    screen.getByText(/No tickets yet/),
  );
  fireEvent.change(input, { target: { value: "Yes" } });
  fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
  await waitFor(() =>
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ stintId: stint.id, text: "Yes" }),
      undefined,
    ),
  );
  await waitFor(() => expect(view.container.querySelector("[data-reply-panel]")).toBeNull());
  fetcher.mockRestore();
});

test("a waiting gate retains an editable composer and shows the last message", async () => {
  const { snapshot, stint } = replyDockFixture(true);
  const state = {
    item: snapshot.workItems[0],
    workflows: snapshot.workflows,
    workflow: snapshot.workflows.feature,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "spec"),
    agents: [],
    t: en,
  } as unknown as DrawerState;
  const reply = vi.fn();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null }), {
      status: 200,
    }),
  );
  const view = render(<RequestArea state={state} onOptimisticReply={reply} />);
  const input = screen.getByRole("textbox", { name: en.conversation.reply });
  expect(input).not.toHaveFocus();
  expect(screen.queryByText(en.conversation.requestCount(1, 1))).toBeNull();
  expect(screen.getByText("“Does this look right?”")).toBeVisible();
  const row = document.createElement("div");
  row.id = `message-${stint.id}-last`;
  row.tabIndex = -1;
  const scroll = vi.fn();
  Object.defineProperty(row, "scrollIntoView", { value: scroll });
  document.body.append(row);
  fireEvent.click(screen.getByRole("button", { name: en.conversation.viewFullMessage }));
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
  expect(row).toHaveFocus();
  row.remove();
  fireEvent.change(input, { target: { value: "Please change it" } });
  fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
  await waitFor(() =>
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ stintId: stint.id, text: "Please change it" }),
      undefined,
    ),
  );
  view.unmount();
  fetcher.mockRestore();
});
