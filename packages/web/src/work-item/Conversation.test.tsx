// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, summarizeStint } from "@stintwork/core";
import { expect, test } from "vitest";
import { missingEvidence } from "../HandoffCard";
import { en } from "../i18n/en";
import { recoveryStint } from "../recovery-test-fixtures";
import { conversationSegments, segmentLabel } from "./Conversation";
import type { DrawerState } from "./useDrawerState";

test("segments sort oldest first and merge the live stint by id", () => {
  const active = recoveryStint();
  const old = { ...summarizeStint(active), id: "old", startedAt: "2025-01-01" };
  const segments = conversationSegments([summarizeStint(active), old], active);
  expect(segments.map((stint) => stint.id)).toEqual(["old", active.id]);
  expect(segments[1]).toBe(active);
});

test("proposals stay with their originating stint and a failed decision can be retried", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const old = {
    ...recoveryStint("resumed"),
    id: "old",
    status: "finished" as const,
    startedAt: "2025-01-01",
  };
  const recent = { ...old, id: "recent", startedAt: "2026-01-01" };
  const snapshot = recoverySnapshot(recent);
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [summarizeStint(old), summarizeStint(recent)];
  item.memoryProposals = [old, recent].map((stint, index) => ({
    kind: "memory-proposal" as const,
    id: stint.id,
    workItem: item.slug,
    stintId: stint.id,
    agent: stint.agent,
    ticket: null,
    title: "Proposal",
    details: "",
    raisedAt: stint.startedAt,
    path: `file-${index}.md`,
    diff: `change-${index}`,
    baseCommit: "base",
    checkpointCommit: "head",
  }));
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) =>
      String(url).includes("memory-proposals")
        ? new Response(JSON.stringify({ reason: "Try again" }), { status: 409 })
        : new Response(JSON.stringify({ stint: old })),
    );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const segments = within(screen.getByRole("region", { name: "Conversation" })).getAllByRole(
    "listitem",
  );
  expect(within(segments[0]).getByText(/file-0.md/)).toBeVisible();
  expect(within(segments[1]).getByText(/file-1.md/)).toBeVisible();
  const area = screen.getByRole("region", { name: "Requests" });
  await userEvent.setup().click(within(area).getByRole("button", { name: "Next request" }));
  expect(within(area).getByText("file-1.md")).toBeVisible();
  await userEvent
    .setup()
    .click(within(area).getByRole("button", { name: "Reject memory proposal" }));
  expect(await within(area).findByRole("alert")).toHaveTextContent("Try again");
  expect(within(area).getByRole("button", { name: "Reject memory proposal" })).toBeEnabled();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("divider names stage, agent and ticket; missing evidence is explicit", () => {
  const stint = { ...summarizeStint(recoveryStint()), stage: "clarify", ticket: 3, handoff: null };
  const state = {
    workflow: builtInWorkflows.feature,
    t: en,
    agents: [],
    item: {},
  } as unknown as DrawerState;
  expect(segmentLabel(stint, state)).toContain("Clarify · Codex · Ticket 03");
  expect(missingEvidence(stint)).toEqual({ handoff: true, checkpoint: true });
  expect(
    missingEvidence({
      ...stint,
      handoff: {
        stint: "old",
        agent: "codex",
        stoppedAt: "Done",
        unresolved: "None",
        nextStep: "Next",
      },
      checkpointCommit: "abc",
    }),
  ).toEqual({ handoff: false, checkpoint: false });
});

test("rerendering a snapshot does not refetch an unchanged historical stint", async () => {
  const { render, screen, waitFor, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const ended = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T10:05:00Z",
  };
  const snapshot = recoverySnapshot(ended);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ stint: ended })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const segment = conversation.querySelector(":scope > div > ol > li") as HTMLElement;
  expect(within(segment).getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("Codex");
  expect(segment.querySelector("time")).toHaveAttribute("datetime", ended.startedAt);
  expect(segment).toHaveTextContent("finished");
  expect(within(segment).queryByRole("status", { name: "Stint" })).not.toBeInTheDocument();
  expect(await within(segment).findByText("Stint resumed after server restart")).toBeVisible();
  expect(within(segment).getByText("Recovery details").closest("details")).not.toHaveAttribute(
    "open",
  );
  view.rerender(<Board snapshot={structuredClone(snapshot)} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("active conversation keeps review in More and removes the start action from its footer", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const userEvent = (await import("@testing-library/user-event")).default;
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const active = { ...recoveryStint("resumed"), waiting: true };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(active)} />);
  const main = screen.getByRole("main", { name: "Recovery 原文" });
  const footer = main.querySelector("footer");
  expect(footer).not.toBeNull();
  if (!footer) throw new Error("Missing footer");
  expect(within(footer).queryByRole("button", { name: "Start stint" })).not.toBeInTheDocument();
  expect(
    within(footer).queryByText("A stint is already active for this work item."),
  ).not.toBeInTheDocument();
  expect(within(footer).queryByRole("button", { name: "Open review" })).not.toBeInTheDocument();
  const user = userEvent.setup();
  await user.click(within(main).getByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Open review" }));
  expect(await screen.findByRole("dialog")).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("ending without approval asks for confirmation and uses the stop action", async () => {
  const { render, screen, within, waitFor } = await import("@testing-library/react");
  const userEvent = (await import("@testing-library/user-event")).default;
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const active = { ...recoveryStint("resumed"), waiting: true };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(active)} />);
  const user = userEvent.setup();
  const main = screen.getByRole("main", { name: "Recovery 原文" });
  await user.click(within(main).getByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "End stint without approving" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(fetcher).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "End stint without approving" }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(`/api/stints/${active.id}/stop`, { method: "POST" }),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("inspection discards a late diff when the work item changes and refreshes on HEAD", async () => {
  const { render, screen, waitFor } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const user = userEvent.setup();
  const { vi } = await import("vitest");
  const { WorkItemDrawer } = await import("../WorkItemDrawer");
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  const items = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/spec.md": "# First spec",
      ".scratch/second/spec.md": "# Second spec",
    }),
    { name: "Project" },
  ).workItems;
  let finishFirst!: (response: Response) => void;
  const diff = (head: string) => ({
    branch: "branch",
    mainBranch: "main",
    mainCommit: "a",
    mergeBase: "b",
    headCommit: head,
    files: [],
  });
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    if (String(input).includes("/first/diff"))
      return new Promise((resolve) => {
        finishFirst = resolve;
      });
    return Promise.resolve(new Response(JSON.stringify(diff("second-head"))));
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  const view = render(<WorkItemDrawer item={items[0]} onClose={() => {}} conversation />);
  const trigger = screen.getByRole("button", { name: "Inspect work item" });
  expect(trigger).toHaveAttribute("aria-pressed", "false");
  expect(trigger.closest("header")).toContainElement(
    screen.getByRole("button", { name: "Work item details" }),
  );
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("tab")).toHaveLength(3);
  await user.click(screen.getByRole("tab", { name: "Diff" }));
  await waitFor(() => expect(finishFirst).toBeDefined());
  view.rerender(
    <WorkItemDrawer item={{ ...items[1], headCommit: "new" }} onClose={() => {}} conversation />,
  );
  expect(await screen.findByText("second-", { exact: false })).toBeVisible();
  finishFirst(new Response(JSON.stringify(diff("old-head"))));
  await waitFor(() => expect(screen.queryByText("old-hea")).not.toBeInTheDocument());
  view.rerender(
    <WorkItemDrawer item={{ ...items[1], headCommit: "newer" }} onClose={() => {}} conversation />,
  );
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/second/diff"))).toHaveLength(
      2,
    ),
  );
  await user.click(screen.getByRole("button", { name: "Close panel" }));
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-pressed", "false");
  view.unmount();
  fetcher.mockRestore();
  vi.unstubAllGlobals();
});

test("inspection sheet closes with Escape and returns focus to its header toggle", async () => {
  const { render, screen, waitFor, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { vi } = await import("vitest");
  const { WorkItemDrawer } = await import("../WorkItemDrawer");
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const item = indexProject(createMemoryRepoFiles({ ".scratch/first/spec.md": "# First" }), {
    name: "Project",
  }).workItems[0];
  const user = userEvent.setup();
  const view = render(
    <>
      <button type="button">Outside</button>
      <WorkItemDrawer item={item} onClose={() => {}} conversation />
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Inspect work item" });
  await user.click(trigger);
  const sheet = screen.getByRole("dialog", { name: "Inspect work item" });
  expect(within(sheet).getAllByRole("tab")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Inspect work item" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-pressed", "false");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Inspect work item" })).not.toBeInTheDocument(),
  );
  await user.click(trigger);
  expect(screen.getByRole("button", { name: "Inspect work item" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const outside = screen.getByRole("button", { name: "Outside" });
  await user.click(outside);
  await waitFor(() => expect(trigger).toHaveAttribute("aria-pressed", "false"));
  expect(outside).toHaveFocus();
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Inspect work item" })).not.toBeInTheDocument(),
  );
  await user.click(trigger);
  await user.keyboard("{Escape}");
  if (trigger.getAttribute("aria-pressed") === "true") await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAttribute("aria-pressed", "false");
  view.unmount();
  vi.unstubAllGlobals();
});

test("conversation gate confirms unresolved items and retains the approved handoff", async () => {
  const { render, screen, within, waitFor } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const stint = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abcdef0123456789",
    handoff: {
      stint: "recovery-stint",
      agent: "codex" as const,
      stoppedAt: "Finished",
      unresolved: "Which format?",
      nextStep: "Approve",
    },
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [summarizeStint(stint)];
  item.memoryProposals = [];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) =>
      String(url).includes("/gates/")
        ? new Response(JSON.stringify({ stage: "ship" }))
        : new Response(JSON.stringify({ stint })),
    );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  expect(screen.getByRole("region", { name: "Conversation" })).toHaveTextContent(
    "Do gate · Waiting for you · see below",
  );
  const gate = await screen.findByRole("region", { name: "Do gate" });
  const approve = within(gate).getByRole("button", { name: "Approve Do" });
  expect(approve).toBeEnabled();
  expect(within(gate).getByText("Which format?")).toBeVisible();
  await userEvent.setup().click(approve);
  const dialog = screen.getByRole("alertdialog");
  await userEvent.setup().click(within(dialog).getByRole("checkbox"));
  await userEvent.setup().click(within(dialog).getByRole("button", { name: "Approve Do" }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("/gates/do/approve"),
      expect.objectContaining({ body: JSON.stringify({ confirmUnresolved: true }) }),
    ),
  );
  item.stage = "ship";
  item.stages.do = {
    approved: {
      by: "Developer",
      at: "2026-10-26T12:00:00Z",
      commit: "abcdef0123456789",
      unresolvedConfirmed: true,
    },
  };
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  expect(await screen.findByText(/Do approved by Developer/)).toHaveTextContent(
    "unresolved items confirmed",
  );
  expect(screen.getAllByText("Which format?").length).toBeGreaterThan(0);
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("conversation gate explains a missing handoff and links a pending proposal", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const stint = {
    ...recoveryStint("resumed"),
    stage: "clarify",
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    handoff: null,
  };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "clarify";
  item.activeStint = null;
  item.stints = [summarizeStint(stint)];
  item.memoryProposals = [
    {
      kind: "memory-proposal",
      id: "proposal",
      workItem: item.slug,
      stintId: stint.id,
      agent: stint.agent,
      ticket: null,
      title: "Proposal",
      details: "",
      raisedAt: stint.endedAt,
      path: "GLOSSARY.md",
      diff: "+word",
      baseCommit: "base",
      checkpointCommit: "head",
    },
  ];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ stint })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  await userEvent.click(screen.getByRole("button", { name: "Next request" }));
  const gate = await screen.findByRole("region", { name: "Clarify gate" });
  expect(within(gate).getByRole("button", { name: "Approve Clarify" })).toBeDisabled();
  expect(gate).toHaveTextContent(/handoff/i);
  await userEvent.click(screen.getByRole("button", { name: "Previous request" }));
  expect(screen.getByText("GLOSSARY.md", { selector: "h4" })).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("follows growth and anchors a disclosure until navigation returns to the end", async () => {
  const { act, fireEvent, render, screen } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const callbacks = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element) {
        callbacks.set(element, () => this.callback([], this as unknown as ResizeObserver));
      }
      unobserve(element: Element) {
        callbacks.delete(element);
      }
      disconnect() {}
    },
  );
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(recoveryStint("resuming"))} />);
  const viewport = screen.getByRole("region", { name: "Conversation" });
  const content = viewport.firstElementChild;
  if (!content) throw new Error("Missing conversation content");
  expect(content).toHaveClass("shrink-0");
  const resizeContent = callbacks.get(content);
  const resizeViewport = callbacks.get(viewport);
  if (!resizeContent || !resizeViewport) throw new Error("Missing follow observers");
  let height = 1000;
  let top = 0;
  Object.defineProperties(viewport, {
    scrollHeight: {
      configurable: true,
      get: () => height + (Number.parseFloat((content as HTMLElement).style.paddingBottom) || 0),
    },
    clientHeight: { configurable: true, value: 600 },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = Math.max(
          0,
          Math.min(
            value,
            height + (Number.parseFloat((content as HTMLElement).style.paddingBottom) || 0) - 600,
          ),
        );
      },
    },
  });
  act(() => resizeContent());
  expect(top).toBe(400);
  height += 96;
  act(() => resizeContent());
  expect(top).toBe(496);
  act(() => resizeViewport());
  expect(top).toBe(496);
  top = 0;
  fireEvent.scroll(viewport);
  height += 100;
  act(() => resizeContent());
  expect(top).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect(top).toBe(596);
  height += 80;
  act(() => resizeContent());
  expect(top).toBe(676);
  fireEvent.wheel(viewport, { deltaY: -100 });
  height += 40;
  act(() => resizeContent());
  expect(top).toBe(676);
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect(top).toBe(716);
  const summary = screen.getByText("Recovery details").closest("summary");
  if (!summary) throw new Error("Missing recovery disclosure");
  let summaryDocumentTop = top + 200;
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ top: 100 } as DOMRect);
  vi.spyOn(summary, "getBoundingClientRect").mockImplementation(
    () => ({ top: 100 + summaryDocumentTop - top }) as DOMRect,
  );
  fireEvent.click(summary);
  expect(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  height += 200;
  summaryDocumentTop += 75;
  act(() => resizeContent());
  expect(top).toBe(791);
  expect(summary.getBoundingClientRect().top - viewport.getBoundingClientRect().top).toBe(200);
  height += 150;
  act(() => resizeContent());
  expect(top).toBe(791);
  expect(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  fireEvent.wheel(viewport, { deltaY: 200 });
  top = height - 600;
  fireEvent.scroll(viewport);
  expect(screen.queryByRole("button", { name: "Jump to latest" })).not.toBeInTheDocument();
  height += 80;
  act(() => resizeContent());
  expect(top).toBe(height - 600);
  summaryDocumentTop = top + 200;
  fireEvent.keyDown(summary, { key: "Enter" });
  height -= 450;
  const beforeResize = top;
  top = Math.min(top, height - 600);
  act(() => resizeContent());
  expect(top).toBe(beforeResize);
  expect(summary.getBoundingClientRect().top - viewport.getBoundingClientRect().top).toBe(200);
  expect(Number.parseFloat((content as HTMLElement).style.paddingBottom)).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect((content as HTMLElement).style.paddingBottom).toBe("");
  expect(top).toBe(height - 600);
  view.unmount();
  fetcher.mockRestore();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("memory decisions remain read-only in their originating stint", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const stint = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
  };
  const snapshot = recoverySnapshot(stint);
  snapshot.workItems[0].reviewDecisions = ["accepted", "rejected"].map((status, index) => ({
    id: `memory-proposal:${JSON.stringify([stint.id, index ? "AGENTS.md" : "GLOSSARY.md"])}`,
    kind: "memory-proposal" as const,
    status: status as "accepted" | "rejected",
    reason: "",
    by: "Developer",
    at: "2026-10-26T12:00:00Z",
  }));
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ stint })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const history = screen.getByRole("region", { name: "Conversation" });
  expect(await within(history).findByText("Accepted memory proposal GLOSSARY.md")).toBeVisible();
  expect(within(history).getByText("Rejected memory proposal AGENTS.md")).toBeVisible();
  expect(within(history).queryByRole("button", { name: /memory proposal/i })).toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
