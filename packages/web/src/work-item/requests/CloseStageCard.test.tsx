// SPDX-License-Identifier: Apache-2.0
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { builtInWorkflows } from "@stintwork/core";
import { afterEach, expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import type { DrawerState } from "../useDrawerState";
import { CloseStageCard } from "./CloseStageCard";

const state = {
  item: { slug: "first", stage: "clarify", activeStint: { finishing: true, waiting: false } },
  workflow: builtInWorkflows.feature,
  t: en,
  githubReadOnly: false,
} as unknown as DrawerState;
const preview = {
  blockers: [],
  unresolved: "Question?",
  proposals: [{ path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64) }],
};
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => vi.restoreAllMocks());

test.each([
  [en, "Approve and move to Spec"],
  [zhCN, "批准并进入规格"],
] as const)("shows the cleanup reason and retries in the selected language", async (t, title) => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "failed", error: "cleanup-blocked" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const cleanupReason = "Live possible writer: PID 123 (tool). Stop it before retrying.";
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, progress, cleanupReason }))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const user = userEvent.setup();
  render(<CloseStageCard state={{ ...state, t }} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: title });
  expect(within(card).getByRole("alert")).toHaveTextContent(
    t.conversation.closeStage.cleanupBlocked,
  );
  expect(within(card).getByRole("alert")).toHaveTextContent("PID 123 (tool)");
  await user.click(within(card).getByRole("button", { name: t.conversation.closeStage.retry }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("region", { name: title })).toBeNull();
});

test("the resting card exposes approval and closes after a clear preview", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({
        stage: "clarify",
        nextStage: "spec",
        canClose: true,
        blockers: [],
        unresolved: null,
        proposals: [],
      }),
    )
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const resting = {
    ...state,
    item: {
      ...state.item,
      stints: [],
      activeStint: {
        ...(state.item.activeStint as NonNullable<typeof state.item.activeStint>),
        finishing: false,
      },
    },
  } as DrawerState;
  render(<CloseStageCard state={resting} onJump={() => {}} />);
  expect(fetcher).not.toHaveBeenCalled();
  await userEvent.setup().click(screen.getByRole("button", { name: "Approve and move to Spec" }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "POST" });
});

test("Chinese labels and keyboard choices are available", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(response(preview));
  const user = userEvent.setup();
  render(<CloseStageCard state={{ ...state, t: zhCN }} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "批准并进入规格" });
  const checkbox = within(card).getByRole("checkbox", { name: /GLOSSARY/ });
  checkbox.focus();
  await user.keyboard(" ");
  expect(checkbox).not.toBeChecked();
  expect(within(card).getByText(zhCN.conversation.closeStage.warning)).toBeVisible();
});

test.each([
  ["added", null, "# New ADR"],
  ["modified", "# Old", "# Updated"],
  ["deleted", "# Removed", null],
] as const)("opens a %s proposal and preserves its decision", async (kind, before, after) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      proposals: [{ path: "GLOSSARY.md", kind, before, after, hash: "a".repeat(64) }],
    }),
  );
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  const checkbox = within(card).getByRole("checkbox", { name: "GLOSSARY.md" });
  await user.click(checkbox);
  const file = within(card).getByText(`GLOSSARY.md · ${en.conversation.closeStage[kind]}`);
  await user.click(file);
  expect(card.querySelector("[data-diff-path='GLOSSARY.md']")).not.toBeNull();
  await user.click(within(card).getByRole("button", { name: "Preview" }));
  expect(within(card).getByRole("heading", { name: (after ?? before)?.slice(2) })).toBeVisible();
  await user.click(file);
  expect(checkbox).not.toBeChecked();
});

test("preview collects choices and confirms unresolved before closing", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(preview))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  const proposal = within(card).getByRole("checkbox", { name: /GLOSSARY/ });
  expect(proposal).toBeChecked();
  await user.click(proposal);
  expect(within(card).getByText(en.conversation.closeStage.warning)).toBeVisible();
  const button = within(card).getByRole("button", { name: "Confirm and approve" });
  await user.click(button);
  expect(fetcher).toHaveBeenLastCalledWith(
    "/api/work-items/first/close-stage",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        decisions: { "GLOSSARY.md": "reject" },
        previewHashes: { "GLOSSARY.md": "a".repeat(64) },
        unresolvedConfirmed: true,
        confirmedUnresolved: preview.unresolved,
      }),
    }),
  );
  expect(screen.queryByRole("region", { name: "Approve and move to Spec" })).toBeNull();
});

test("a new handoff requires confirmation of the new text before resuming", async () => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({ id, status: "pending" })),
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(preview))
    .mockResolvedValueOnce(
      response({ code: "unresolved-unconfirmed", unresolved: "New question?", progress }, 409),
    )
    .mockResolvedValueOnce(response({ ...preview, unresolved: "New question?", progress }))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "Confirm and approve" }));
  expect(await screen.findByText("New question?")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Confirm and approve" }));
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts).toHaveLength(2);
  expect(JSON.parse(String(posts[0][1]?.body)).confirmedUnresolved).toBe("Question?");
  expect(JSON.parse(String(posts[1][1]?.body)).confirmedUnresolved).toBe("New question?");
});

test("blockers jump to their request and disable approval", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({ ...preview, unresolved: null, blockers: ["permission-pending"] }),
  );
  const jump = vi.fn();
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={jump} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  expect(within(card).getByRole("button", { name: "Approve and move to Spec" })).toBeDisabled();
  await user.click(within(card).getByRole("button", { name: en.conversation.closeStage.jump }));
  expect(jump).toHaveBeenCalledWith("permission");
});

test("failed progress can retry, and newly discovered proposals require review", async () => {
  const failed = {
    steps: [
      { id: "handoff", status: "done" },
      { id: "checkpoint", status: "failed", error: "no-checkpoint" },
    ],
    decisions: {},
    unresolvedConfirmed: false,
  };
  const added = { path: "AGENTS.md", kind: "added", hash: "b".repeat(64) };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, progress: failed }))
    .mockResolvedValueOnce(
      response(
        { code: "proposals-changed", proposals: [preview.proposals[0], added], progress: failed },
        409,
      ),
    )
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, progress: failed }))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  expect(within(card).getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
  await user.click(within(card).getByRole("button", { name: "Retry" }));
  expect(await within(card).findByRole("checkbox", { name: /AGENTS/ })).toBeChecked();
  expect(within(card).getByText(en.conversation.closeStage.newProposal)).toBeVisible();
  await user.click(within(card).getByRole("button", { name: "Approve and move to Spec" }));
  expect(fetcher).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({ method: "POST" }),
  );
  expect(screen.queryByRole("region", { name: "Approve and move to Spec" })).toBeNull();
});

test("shows pending steps while the close request runs", async () => {
  let finish: (value: Response) => void = () => {};
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, unresolved: null }))
    .mockReturnValueOnce(pending);
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  await user.click(within(card).getByRole("button", { name: "Approve and move to Spec" }));
  expect(within(card).getAllByText(/Pending/)).toHaveLength(4);
  expect(within(card).getByRole("button", { name: "Approve and move to Spec" })).toBeDisabled();
  finish(response({ stage: "spec" }));
  await vi.waitFor(() =>
    expect(screen.queryByRole("region", { name: "Approve and move to Spec" })).toBeNull(),
  );
});

test("keeps failed progress, disabled retry and its reasons before the checklist", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      blockers: ["agent-working"],
      progress: {
        steps: [
          { id: "handoff", status: "done" },
          { id: "checkpoint", status: "failed", error: "no-checkpoint" },
          { id: "memory", status: "pending" },
          { id: "approval", status: "pending" },
        ],
        decisions: {},
        unresolvedConfirmed: false,
      },
    }),
  );
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  const progress = card.querySelector<HTMLElement>("[data-close-progress]");
  if (!progress) throw new Error("Progress panel missing");
  expect(progress).toHaveClass("sticky");
  expect(within(progress).getAllByRole("listitem")).toHaveLength(4);
  expect(within(progress).getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
  expect(within(progress).getByText(en.conversation.closeStage.working)).toBeVisible();
  expect(within(progress).getByText(en.conversation.closeStage.confirmFirst)).toBeVisible();
  expect(within(progress).getByRole("button", { name: "Confirm and approve" })).toBeDisabled();
  expect(
    progress.compareDocumentPosition(within(card).getByRole("checkbox", { name: /GLOSSARY/ })) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("waiting stage accepts the real preview and opens its compact bar", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      stage: "clarify",
      nextStage: "spec",
      canClose: true,
      requirements: [{ id: "spec", ready: true }],
      proposals: [],
      unresolved: null,
      blockers: [],
    }),
  );
  const waiting = {
    ...state,
    item: { ...state.item, activeStint: { waiting: true } },
  } as DrawerState;
  const user = userEvent.setup();
  render(<CloseStageCard state={waiting} onJump={() => {}} />);
  const bar = await screen.findByRole("button", {
    name: /Ready to close Clarify/,
  });
  expect(bar).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText(en.conversation.closeStage.loading)).toBeNull();
  await user.click(bar);
  const card = await screen.findByRole("region", { name: "Approve and move to Spec" });
  expect(within(card).getByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
});

test("preview failure offers a retry that loads the card", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(response(preview));
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(en.conversation.closeStage.loadFailed);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("region", { name: "Approve and move to Spec" })).toBeVisible();
});

test("an unresponsive preview times out and offers retry", async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
  const { act } = await import("@testing-library/react");
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10000);
  });
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20000);
  });
  expect(screen.getByRole("alert")).toHaveTextContent(en.conversation.closeStage.loadFailed);
  expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  vi.useRealTimers();
});

test("collapsed waiting card does not fetch or show failure until opened", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(response(preview));
  const waiting = {
    ...state,
    item: { ...state.item, activeStint: { waiting: true } },
  } as DrawerState;
  const user = userEvent.setup();
  render(<CloseStageCard state={waiting} onJump={() => {}} />);
  const bar = screen.getByRole("button", { name: /Ready to close Clarify/ });
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(bar);
  expect(await screen.findByRole("alert")).toHaveTextContent(en.conversation.closeStage.loadFailed);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("region", { name: "Approve and move to Spec" })).toBeVisible();
});

test("a finished stint starts with the compact bar and no preview request", () => {
  const fetcher = vi.spyOn(globalThis, "fetch");
  const finished = { ...state, item: { ...state.item, activeStint: null } } as DrawerState;
  render(<CloseStageCard state={finished} onJump={() => {}} />);
  expect(screen.getByRole("button", { name: /Ready to close Clarify/ })).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

test("a close already starting opens the collapsed card", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(response(preview));
  const waiting = {
    ...state,
    item: { ...state.item, activeStint: { waiting: true } },
  } as DrawerState;
  const view = render(<CloseStageCard state={waiting} onJump={() => {}} />);
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByRole("region", { name: "Approve and move to Spec" })).toBeVisible();
});
