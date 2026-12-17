// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import { builtInWorkflows, type StartIntent } from "@stintwork/core";
import { expect, test, vi } from "vitest";
import { en } from "../i18n/en";
import { Footer } from "./Footer";
import type { DrawerState } from "./useDrawerState";

vi.mock("../BriefPreview", () => ({
  StageBriefPreview: () => <button type="button">Manual stage start</button>,
  TicketBriefPreview: () => null,
  useBriefPreviewStarting: () => false,
}));
vi.mock("./requests/queue", () => ({ developerRequests: () => [] }));
vi.mock("./requests/RequestArea", () => ({ RequestArea: () => <div>Request area</div> }));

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
  workflows: {},
  workflow: builtInWorkflows.feature,
  stage: builtInWorkflows.feature.stages[1],
  t: en,
  showStageAction: true,
  activeTab: "stints",
  gateAction: {},
} as unknown as DrawerState;

test.each([
  ["close-pending", false],
  ["ready", false],
  ["starting", false],
  ["uncertain", false],
  ["failed", true],
  ["blocked", true],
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
