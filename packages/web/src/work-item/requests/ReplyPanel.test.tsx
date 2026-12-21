// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { recoverySnapshot, recoveryStint } from "../../recovery-test-fixtures";
import type { DrawerState } from "../useDrawerState";
import { ReplyPanel } from "./ReplyPanel";

function setup() {
  const stint = {
    ...recoveryStint("resumed"),
    stage: "tickets",
    waiting: true,
    events: [{ type: "message" as const, id: "last", text: "Earlier.\n\n**Is this right?**" }],
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "tickets";
  item.tickets = [];
  const state = {
    item,
    workflow: snapshot.workflows.feature,
    workflows: snapshot.workflows,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "tickets"),
    agents: [],
    t: en,
  } as unknown as DrawerState;
  return { stint, state };
}
test("shows the waiting message without another reply field", () => {
  const { state, stint } = setup();
  render(<ReplyPanel state={state} stint={stint} />);
  expect(screen.getByText(/No tickets yet/)).toBeVisible();
  expect(screen.getByText("“Is this right?”")).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "More" })).toBeNull();
});

test("More exposes approval and preserves focus in another text field", async () => {
  const { state, stint } = setup();
  const approve = vi.fn();
  const other = document.createElement("input");
  document.body.append(other);
  other.focus();
  render(<ReplyPanel state={state} stint={stint} onApprove={approve} />);
  expect(other).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Approve and move/ }));
  expect(approve).toHaveBeenCalledOnce();
  other.remove();
});
