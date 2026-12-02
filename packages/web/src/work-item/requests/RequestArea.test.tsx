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
  expect(within(area).getByText("1 / 3")).toBeVisible();
  await user.click(within(area).getByRole("button", { name: /Proceed 原文/ }));
  expect(await within(area).findByRole("alert")).toHaveTextContent("Try again");
  expect(within(area).getByRole("button", { name: /Proceed 原文/ })).toBeEnabled();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByText("What next?")).toBeVisible();
  expect(within(area).getByRole("textbox", { name: "Reply to the agent" })).toBeVisible();
  await user.click(within(area).getByRole("button", { name: "Next request" }));
  expect(await within(area).findByText("Could not load stage requirements.")).toBeVisible();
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
  expect(within(queue).getAllByRole("article")).toHaveLength(snapshot.attentionItems.length + 2);
  const waiting = within(queue).getByRole("heading", { name: "Codex is waiting for you" });
  expect(waiting).toBeVisible();
  expect(within(queue).queryByText("Finish stint")).toBeNull();
  const waitingItem = waiting.closest("article");
  if (!waitingItem) throw new Error("Missing waiting item");
  await user.click(within(waitingItem).getByRole("button", { name: /Recovery/ }));
  const area = await screen.findByRole("region", { name: "Requests" });
  expect(within(area).getByText("2 / 3")).toBeVisible();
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
  const queue = screen.getByRole("dialog", { name: /^Needs you/ });
  const waiting = within(queue)
    .getByRole("heading", { name: "Codex is waiting for you" })
    .closest("article");
  if (!waiting) throw new Error("Missing waiting request");
  await user.click(within(waiting).getByRole("button", { name: /Recovery/ }));
  expect(await screen.findByRole("region", { name: "Conversation" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Requests" })).toHaveTextContent("What next?");
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("Needs you opens the close-stage request", async () => {
  const stint = { ...recoveryStint("resumed"), waiting: true, events: [] };
  const snapshot = recoverySnapshot(stint);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ proposals: [], blockers: [], unresolved: null })),
  );
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  const close = within(queue)
    .getByRole("heading", { name: "Approve and move to Review" })
    .closest("article");
  if (!close) throw new Error("Missing close request");
  await user.click(within(close).getByRole("button", { name: /Recovery/ }));
  expect(await screen.findByRole("region", { name: "Approve and move to Review" })).toBeVisible();
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

test("saved failed close remains reachable from Needs you", async () => {
  const { summarizeStint } = await import("@stintwork/core");
  const failed = {
    ...recoveryStint("resumed"),
    status: "failed" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: null,
  };
  const snapshot = recoverySnapshot(failed);
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [summarizeStint(failed)];
  const progress = {
    stage: item.stage,
    stintId: failed.id,
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "done" },
      { id: "checkpoint", status: "failed", error: "no-checkpoint" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("close-stage")
              ? { proposals: [], blockers: ["stint-not-ended"], unresolved: null, progress }
              : { stint: failed },
          ),
        ),
    );
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(await screen.findByRole("button", { name: /^Needs you [1-9]/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  const heading = await within(queue).findByRole("heading", { name: "Approve and move to Review" });
  const article = heading.closest("article");
  if (!article) throw new Error("Missing request");
  await user.click(within(article).getByRole("button", { name: /Recovery/ }));
  const card = await screen.findByRole("region", { name: "Approve and move to Review" });
  expect(await within(card).findByText(/ended without a checkpoint/)).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test.each([undefined, "previous-stint"])(
  "working stage shows saved close progress (recorded stint %s)",
  async (recordedStint) => {
    const stint = { ...recoveryStint("resumed"), waiting: false, finishing: false, events: [] };
    const snapshot = recoverySnapshot(stint);
    const progress = {
      ...(recordedStint ? { stage: snapshot.workItems[0].stage, stintId: recordedStint } : {}),
      decisions: {},
      unresolvedConfirmed: false,
      steps: [
        { id: "handoff", status: "done" },
        { id: "checkpoint", status: "failed", error: "no-checkpoint" },
        { id: "memory", status: "pending" },
        { id: "approval", status: "pending" },
      ],
    };
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            stage: snapshot.workItems[0].stage,
            proposals: [],
            blockers: ["agent-working"],
            unresolved: null,
            progress,
          }),
        ),
    );
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={snapshot} />);
    const card = await screen.findByRole("region", { name: "Approve and move to Review" });
    expect(within(card).getByText("The agent is working")).toBeVisible();
    expect(within(card).getByRole("button", { name: "Retry" })).toBeDisabled();
    expect(within(card).getByText(/ended without a checkpoint/)).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    window.history.replaceState(null, "", "/");
  },
);

test("current-stage progress is reachable when the originating stint is unavailable", async () => {
  const snapshot = recoverySnapshot();
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [];
  const progress = {
    stage: "do",
    stintId: "missing",
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "failed", error: "finish-failed" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          stage: "do",
          proposals: [],
          blockers: ["no-stage-stint"],
          unresolved: null,
          progress,
        }),
      ),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Review" });
  expect(within(card).getByText("Could not collect the handoff.")).toBeVisible();
  expect(within(card).getByRole("button", { name: "Retry" })).toBeDisabled();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("progress from a different stage does not create a close request", async () => {
  const { waitFor } = await import("@testing-library/react");
  const stint = { ...recoveryStint("resumed"), waiting: false, finishing: false, events: [] };
  const snapshot = recoverySnapshot(stint);
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          stage: "do",
          proposals: [],
          blockers: [],
          unresolved: null,
          progress: {
            stage: "spec",
            stintId: stint.id,
            decisions: {},
            unresolvedConfirmed: false,
            steps: [],
          },
        }),
      ),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(screen.queryByRole("region", { name: "Approve and move to Review" })).toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
