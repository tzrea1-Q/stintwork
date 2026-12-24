// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { replyDockFixture } from "../../../e2e/reply-dock.fixture";
import { en } from "../../i18n/en";
import type { DrawerState } from "../useDrawerState";
import { StageOutput } from "./StageOutput";

test("ticket rows disclose their bodies and show their actual blockers", () => {
  const { snapshot } = replyDockFixture(false);
  const item = snapshot.workItems[0];
  item.tickets = [
    {
      number: 1,
      slug: "one",
      title: "First",
      status: "ready",
      resolved: false,
      blockedBy: [99],
      blocked: true,
      comments: [],
      path: "one",
      body: "# 01 First\nStatus: ready\nBlocked by: 99\n\n## What to build\n**First paragraph**.\n\nMore detail.",
    },
  ];
  const state = {
    item,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "tickets"),
    t: en,
    ticketNumber: (number: number) => String(number).padStart(2, "0"),
  } as unknown as DrawerState;
  render(<StageOutput state={state} />);
  const row = screen.getByRole("button", { name: /First/ });
  expect(row).toHaveTextContent("Blocked by 99");
  expect(row).toHaveTextContent("First paragraph.");
  expect(row).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(row);
  expect(row).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("More detail.")).toBeVisible();
});

test("only a ready ticket can start, and other tickets show their status", () => {
  const { snapshot } = replyDockFixture(false);
  const item = snapshot.workItems[0];
  const ticket = (number: number, status: string, resolved = false) => ({
    number,
    slug: `t${number}`,
    title: `Ticket ${number}`,
    status,
    resolved,
    blockedBy: [],
    blocked: false,
    comments: [],
    path: `${number}`,
    body: `# 0${number} Ticket\n\n**What to build:** Outcome ${number}.\n`,
  });
  item.tickets = [
    ticket(1, "ready-for-agent"),
    ticket(2, "needs-info"),
    ticket(3, "wontfix", true),
  ];
  const state = {
    item,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "tickets"),
    t: en,
    ticketNumber: (number: number) => String(number).padStart(2, "0"),
  } as unknown as DrawerState;
  render(<StageOutput state={state} />);
  expect(screen.getByText("3 tickets · 1 can start now")).toBeVisible();
  expect(screen.getByRole("button", { name: /Ticket 1/ })).toHaveTextContent("Can start now");
  expect(screen.getByRole("button", { name: /Ticket 1/ })).toHaveTextContent("Outcome 1.");
  for (const name of [/Ticket 2/, /Ticket 3/])
    expect(screen.getByRole("button", { name })).not.toHaveTextContent("Can start now");
});

test("spec output follows snapshot changes and opens the full spec", () => {
  const { snapshot } = replyDockFixture(true);
  const item = snapshot.workItems[0];
  item.spec = { path: "spec.md", text: "# First spec\n\n## Solution\nFirst solution." };
  const state = {
    item,
    stage: snapshot.workflows.feature.stages.find((stage) => stage.id === "spec"),
    t: en,
    ticketNumber: (number: number) => String(number).padStart(2, "0"),
  } as unknown as DrawerState;
  const open = vi.fn();
  window.addEventListener("stintwork:open-spec", open);
  const view = render(<StageOutput state={state} />);
  expect(screen.getByText("First solution.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "View full spec" }));
  expect(open).toHaveBeenCalledOnce();
  item.spec = { ...item.spec, text: "# Revised spec\n\n## Solution\nNew solution." };
  view.rerender(<StageOutput state={{ ...state }} />);
  expect(screen.getByText("New solution.")).toBeVisible();
  window.removeEventListener("stintwork:open-spec", open);
});
