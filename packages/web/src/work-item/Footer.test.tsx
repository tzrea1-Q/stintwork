// SPDX-License-Identifier: Apache-2.0

import { builtInWorkflows, type StartIntent } from "@stintwork/core";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { en } from "../i18n/en";
import { zhCN } from "../i18n/zh-CN";
import { Footer, showStartCard } from "./Footer";
import type { DrawerState } from "./useDrawerState";

vi.mock("@stintwork/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@stintwork/core")>()),
  briefAvailability: () => null,
  stageAgent: () => "codex",
}));
const availability = vi.hoisted(() => ({ reason: "" }));
vi.mock("../BriefPreview", () => ({
  StageBriefPreview: () => (
    <div>
      <button type="button" disabled={!!availability.reason}>
        Manual stage start
      </button>
      {availability.reason && <p>{availability.reason}</p>}
    </div>
  ),
  TicketBriefPreview: () => null,
  useBriefPreviewStarting: () => false,
}));
const requests = vi.hoisted(() => ({ pending: false }));
vi.mock("./requests/queue", () => ({ developerRequests: () => (requests.pending ? [{}] : []) }));
vi.mock("./requests/RequestArea", () => ({
  RequestArea: () => (
    <div>
      <div>Request area</div>
      <textarea aria-label="Message" />
    </div>
  ),
}));

const intent: StartIntent = {
  workItem: "first",
  cause: { stage: "clarify", commit: "abc" },
  targetStage: "spec",
  agent: "codex",
  settings: { permissionLevel: "ask" },
  startId: "start",
  attempts: [],
  state: "ready",
};
const state = {
  item: { stints: [{}], activeStint: null, nextStart: intent },
  agents: [],
  ticketNumber: (number: number) => String(number),
  workflows: builtInWorkflows,
  workflow: builtInWorkflows.feature,
  stage: builtInWorkflows.feature.stages[1],
  t: en,
  showStageAction: true,
  activeTab: "stints",
  gateAction: {},
} as unknown as DrawerState;

test.each([en, zhCN])("unavailable start remains in the start card", (t) => {
  availability.reason = t.stints.alreadyActive;
  const view = render(
    <Footer conversation state={{ ...state, t, item: { ...state.item, nextStart: undefined } }} />,
  );
  expect(view.container.querySelector("[data-start-card]")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Manual stage start" })).toBeDisabled();
  expect(screen.getByText(t.stints.alreadyActive)).toBeVisible();
  availability.reason = "";
});

test.each([
  ["close-pending", false],
  ["ready", false],
  ["starting", false],
  ["uncertain", false],
  ["failed", false],
  ["blocked", false],
  ["started", true],
] as const)("manual stage start for %s: %s", (nextState, visible) => {
  render(
    <Footer
      conversation
      state={{ ...state, item: { ...state.item, nextStart: { ...intent, state: nextState } } }}
    />,
  );
  expect(!!screen.queryByRole("button", { name: "Manual stage start" })).toBe(visible);
});

test.each(["failed", "blocked"] as const)(
  "no stage start is rendered after the message for %s",
  (status) => {
    const view = render(
      <Footer
        conversation
        state={{ ...state, item: { ...state.item, nextStart: { ...intent, state: status } } }}
      />,
    );
    const message = screen.getByRole("textbox", { name: "Message" });
    for (const button of view.container.querySelectorAll("button"))
      expect(message.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(0);
  },
);

test.each([
  ["fixing", false],
  ["checking", false],
  ["re-reviewing", false],
  ["waiting", true],
] as const)("manual stage start during Review %s: %s", (phase, visible) => {
  render(
    <Footer
      conversation
      state={{
        ...state,
        item: { ...state.item, nextStart: undefined, reviewRound: { phase, automatic: true } },
      }}
    />,
  );
  expect(!!screen.queryByRole("button", { name: "Manual stage start" })).toBe(visible);
});

test.each([
  ["stage or ticket start", {}, true],
  ["not conversation", { conversation: false }, false],
  ["running stint", { active: true }, false],
  ["no start", { start: false }, false],
  [
    "pending requests, ship, paused or waiting sequence, automatic next start",
    { requests: true },
    false,
  ],
  ["start in progress", { starting: true }, false],
  ["gate message or error", { message: true }, false],
] as const)("start card: %s", (_label, override, expected) => {
  expect(
    showStartCard({
      conversation: true,
      active: false,
      start: true,
      requests: false,
      starting: false,
      message: false,
      ...override,
    }),
  ).toBe(expected);
});

test.each([
  "stage",
  "ticket",
  "running",
  "request",
  "paused",
  "waiting",
  "automatic",
  "gate",
] as const)("footer preserves the correct surface for %s", (scenario) => {
  requests.pending = scenario === "request" || scenario === "paused";
  const item = {
    ...state.item,
    nextStart: scenario === "automatic" ? intent : undefined,
    activeStint: scenario === "running" ? {} : null,
    sequence: scenario === "paused" || scenario === "waiting" ? { state: scenario } : undefined,
  };
  const nextTicket = scenario === "ticket" ? { number: 1, title: "Ready" } : undefined;
  const view = render(
    <Footer
      conversation
      state={{
        ...state,
        item: item as DrawerState["item"],
        showStageAction: !nextTicket,
        nextTicket: nextTicket as DrawerState["nextTicket"],
        gateAction:
          scenario === "gate" ? { ...state.gateAction, message: "Gate message" } : state.gateAction,
      }}
    />,
  );
  expect(!!view.container.querySelector("[data-start-card]")).toBe(
    scenario === "stage" || scenario === "ticket",
  );
  expect(screen.getByText("Request area")).toBeVisible();
  requests.pending = false;
});

test("merge in progress hides starts and approval while keeping Open review secondary", () => {
  const item = {
    ...state.item,
    nextStart: undefined,
    worktreePath: "/worktree",
    conflictMerge: { mainBranch: "main", mainCommit: "a".repeat(40), unresolved: [] },
  };
  render(<Footer state={{ ...state, item, reviewPrimary: true, approvePrimary: true }} />);
  expect(screen.queryByRole("button", { name: "Manual stage start" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
  const review = screen.getByRole("button", { name: "Open review" });
  expect(review).toBeVisible();
  expect(review).toHaveClass("bg-card");
  expect(review).not.toHaveClass("bg-primary");
});

test("conversation with no secondary actions leaves no empty container", () => {
  const view = render(
    <Footer
      conversation
      state={{
        ...state,
        showStageAction: false,
        item: { ...state.item, nextStart: undefined, worktreePath: "/worktree" },
      }}
    />,
  );
  expect(screen.queryByRole("button", { name: "Open review" })).toBeNull();
  expect(view.container.querySelector("[data-request-secondary]")).toBeNull();
});
