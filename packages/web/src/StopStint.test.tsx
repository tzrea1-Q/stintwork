// SPDX-License-Identifier: Apache-2.0
import {
  applyStintLogEntry,
  createMemoryRepoFiles,
  indexProject,
  type Stint,
  summarizeStint,
} from "@stintwork/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, expect, test, vi } from "vitest";
import { StintStream } from "./StintStream";
import { WorkItemDrawer } from "./WorkItemDrawer";

const item = indexProject(
  createMemoryRepoFiles({
    ".scratch/first/spec.md": "# First",
    ".scratch/first/issues/05-stop.md": "# Stop\nStatus: ready-for-agent\nBlocked by: none",
  }),
  { name: "Project" },
).workItems[0];
const stint = applyStintLogEntry(null, {
  type: "started",
  at: "2026-10-09T10:00:00Z",
  stint: {
    id: "first",
    workItem: "first",
    stage: "implement",
    ticket: 5,
    agent: "codex",
    worktree: { path: "/worktree", branch: "stintwork/first" },
    baseCommit: "base",
    brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Brief" },
  },
}) as Stint;

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

test("ending from the drawer posts the stint id and shows stopped history with its checkpoint and handoff", async () => {
  const success = vi.spyOn(toast, "success");
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(url === "/api/agents" ? { agents: [] } : { stintId: stint.id }),
          { status: url === "/api/agents" ? 200 : 202 },
        ),
    ),
  );
  const { rerender } = render(
    <WorkItemDrawer
      item={{ ...item, activeStint: stint, stints: [summarizeStint(stint)] }}
      onClose={() => {}}
    />,
  );
  expect(
    document.querySelectorAll(
      ".drawer-footer .footer-primary button, .drawer-footer button.bg-primary",
    ),
  ).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "End stint without approving" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "End stint without approving",
    }),
  );
  expect(fetch).toHaveBeenCalledWith("/api/stints/first/stop", { method: "POST" });
  await waitFor(() => expect(success).toHaveBeenCalledWith("Stop requested."));
  success.mockRestore();
  expect(fetch).toHaveBeenCalledTimes(2);
  const stopped = applyStintLogEntry(stint, {
    type: "ended",
    at: "2026-10-09T10:01:00Z",
    status: "stopped",
    checkpointCommit: "checkpoint",
    handoff: {
      stint: stint.id,
      agent: "codex",
      stoppedAt: "Partial work",
      unresolved: "Checks",
      nextStep: "Continue",
    },
  }) as Stint;
  rerender(
    <WorkItemDrawer
      item={{ ...item, activeStint: null, stints: [summarizeStint(stopped)] }}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: /Stop/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "Stints" }));
  const history = screen.getByRole("list", { name: "Stint history" });
  expect(history).toHaveTextContent("Codex · Ticket 05 · stopped");
  expect(within(history).getByRole("article", { name: "Handoff" })).toHaveTextContent(
    "Partial work",
  );
  expect(history).toHaveTextContent("Checkpoint checkpo");
  expect(within(history).getByText("checkpo")).toHaveAttribute("title", "checkpoint");
});

test("a failed Stop displays its error and lets the developer retry", async () => {
  const failure = vi.spyOn(toast, "error");
  const user = userEvent.setup();
  let attempts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/agents"
        ? new Response('{"agents":[]}', { status: 200 })
        : new Response("{}", { status: ++attempts === 1 ? 503 : 202 }),
    ),
  );
  render(
    <WorkItemDrawer
      item={{ ...item, activeStint: stint, stints: [summarizeStint(stint)] }}
      onClose={() => {}}
    />,
  );
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "End stint without approving" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "End stint without approving",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not send the action. Try again.",
  );
  expect(failure).toHaveBeenCalledWith("Action failed. See details for more information.");
  failure.mockRestore();
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "End stint without approving",
    }),
  );
  expect(fetch).toHaveBeenLastCalledWith("/api/stints/first/stop", { method: "POST" });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});

test("a failed stint shows its error in history and in the stream, with its checkpoint and no handoff", async () => {
  const failed = applyStintLogEntry(stint, {
    type: "ended",
    at: "2026-10-09T10:01:00Z",
    status: "failed",
    error: "Codex ACP transport closed before the stint ended.",
    checkpointCommit: "checkpoint",
    handoff: null,
  }) as Stint;
  render(
    <WorkItemDrawer item={{ ...item, stints: [summarizeStint(failed)] }} onClose={() => {}} />,
  );
  await userEvent.click(screen.getByRole("tab", { name: "Stints" }));
  const history = screen.getByRole("list", { name: "Stint history" });
  expect(history).toHaveTextContent("Codex · Ticket 05 · failed");
  expect(within(history).getByRole("alert")).toHaveTextContent(failed.error as string);
  expect(history).toHaveTextContent("No handoff was given.");
  expect(history).toHaveTextContent("Checkpoint checkpo");
  expect(within(history).getByText("checkpo")).toHaveAttribute("title", "checkpoint");
  expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  render(<StintStream stint={failed} />);
  expect(
    within(screen.getByRole("log", { name: "Stint messages" })).getByRole("alert"),
  ).toHaveTextContent(failed.error as string);
  expect(screen.getByRole("status", { name: "Stint" })).toHaveTextContent("Stint failed");
});
