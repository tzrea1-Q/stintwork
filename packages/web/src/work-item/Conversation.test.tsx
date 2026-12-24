// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, deriveAttentionItems, summarizeStint } from "@stintwork/core";
import { expect, test } from "vitest";
import { missingEvidence } from "../HandoffCard";
import { en } from "../i18n/en";
import { recoveryStint } from "../recovery-test-fixtures";
import { conversationSegments, segmentLabel } from "./Conversation";
import { FixProgress, ReviewReport, reviewRounds } from "./timeline/ReviewRounds";
import type { DrawerState } from "./useDrawerState";

test("segments sort oldest first and merge the live stint by id", () => {
  const active = recoveryStint();
  const old = { ...summarizeStint(active), id: "old", startedAt: "2025-01-01" };
  const segments = conversationSegments([summarizeStint(active), old], active);
  expect(segments.map((stint) => stint.id)).toEqual(["old", active.id]);
  expect(segments[1]).toBe(active);
});

test("merge gate offers the existing ship actions in the conversation", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "ship";
  item.column = "ship";
  item.activeStint = null;
  item.stints = [];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ merged: { commit: "abc" } })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const requests = screen.getByRole("region", { name: en.conversation.requests });
  expect(within(requests).getByRole("button", { name: "Create pull request" })).toBeVisible();
  const user = userEvent.setup();
  await user.click(within(requests).getByRole("button", { name: "More ways to ship" }));
  await user.click(screen.getByRole("menuitem", { name: "Merge locally only" }));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/work-items/recovery/ship/merge-local",
    expect.objectContaining({ method: "POST" }),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test.each([
  [undefined, "Merged locally at abc1234"],
  ["42", "Merged pull request #42 at abc1234"],
] as const)(
  "merged conversation records its result and offers no stage actions (%s)",
  async (pr, expected) => {
    const { render, screen, within } = await import("@testing-library/react");
    const { Board } = await import("../Board");
    const { recoverySnapshot } = await import("../recovery-test-fixtures");
    const { vi } = await import("vitest");
    const snapshot = recoverySnapshot();
    const item = snapshot.workItems[0];
    item.workflow = "feature";
    item.stage = "ship";
    item.column = "ship";
    item.activeStint = null;
    item.stints = [];
    item.merged = { at: "2026-10-26T11:00:00Z", commit: "abc123456789", ...(pr ? { pr } : {}) };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(<Board snapshot={snapshot} />);
    const main = screen.getByRole("main", { name: item.title });
    expect(
      within(main).getByRole("button", { name: /Ship.*Merged.*Shipped/, expanded: false }),
    ).toBeVisible();
    expect(within(main).getByText(expected, { exact: false })).toBeVisible();
    await (await import("@testing-library/user-event")).default
      .setup()
      .click(within(main).getByRole("button", { name: /Ship.*Merged.*Shipped/ }));
    expect(
      within(main).getByRole("region", { name: "Conversation" }).querySelector("time"),
    ).toHaveAttribute("datetime", "2026-10-26T11:00:00Z");
    expect(within(main).queryByRole("button", { name: "Merge locally" })).not.toBeInTheDocument();
    expect(within(main).queryByRole("button", { name: /Start .* stint/ })).not.toBeInTheDocument();
    view.unmount();
    fetcher.mockRestore();
    window.history.replaceState(null, "", "/");
  },
);

test("proposals stay with their originating stint and a failed decision can be retried", async () => {
  const { render, screen, within } = await import("@testing-library/react");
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
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/api/stints/"))).toHaveLength(
      1,
    ),
  );
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const segment = conversation.querySelector(":scope > div > ol > li") as HTMLElement;
  expect(within(segment).getByRole("heading", { level: 3, name: /Codex/ })).toBeInTheDocument();
  expect(within(segment).getByRole("button", { name: /Codex/ })).toBeVisible();
  const user = (await import("@testing-library/user-event")).default.setup();
  await user.click(within(segment).getByRole("button", { name: /Codex/ }));
  expect(segment.querySelector("time")).toHaveAttribute("datetime", ended.startedAt);
  expect(segment).toHaveTextContent("finished");
  expect(within(segment).queryByRole("status", { name: "Stint" })).not.toBeInTheDocument();
  expect(await within(segment).findByText("Stint resumed after server restart")).toBeVisible();
  expect(
    within(segment).getByText(en.stints.recovery.states.resumed).closest("details"),
  ).not.toHaveAttribute("open");
  view.rerender(<Board snapshot={structuredClone(snapshot)} />);
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/api/stints/"))).toHaveLength(
      1,
    ),
  );
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("active conversation keeps review in the header and removes it from its footer", async () => {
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
  expect(
    within(footer).queryByRole("button", { name: /^Start(?: .+)? stint$/ }),
  ).not.toBeInTheDocument();
  expect(
    within(footer).queryByText("A stint is already active for this work item."),
  ).not.toBeInTheDocument();
  expect(within(footer).queryByRole("button", { name: "Open review" })).not.toBeInTheDocument();
  const user = userEvent.setup();
  const header = main.querySelector(".drawer-header");
  if (!header) throw new Error("Missing header");
  const trigger = within(header as HTMLElement).getByRole("button", { name: "Open review" });
  await user.click(trigger);
  expect(await screen.findByRole("dialog")).toBeVisible();
  await user.keyboard("{Escape}");
  await (await import("@testing-library/react")).waitFor(() => expect(trigger).toHaveFocus());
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
  expect(
    fetcher.mock.calls.some(([url]) => String(url).endsWith(`/stints/${active.id}/stop`)),
  ).toBe(false);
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
  const trigger = screen.getByRole("button", { name: "More actions" });
  expect(trigger.closest("header")).toContainElement(
    screen.getByRole("button", { name: "Work item details" }),
  );
  await user.click(trigger);
  await user.click(screen.getByRole("menuitem", { name: "Inspect work item" }));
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
  const trigger = screen.getByRole("button", { name: "More actions" });
  async function openInspection() {
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Inspect work item" }));
  }
  await openInspection();
  const sheet = screen.getByRole("dialog", { name: "Inspect work item" });
  expect(within(sheet).getAllByRole("tab")).toHaveLength(3);
  await user.click(within(sheet).getByRole("button", { name: "Close panel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  await openInspection();
  const outside = screen.getByRole("button", { name: "Outside" });
  await user.click(outside);
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Inspect work item" })).not.toBeInTheDocument(),
  );
  expect(outside).toHaveFocus();
  await openInspection();
  await user.keyboard("{Escape}");
  if (screen.queryByRole("dialog", { name: "Inspect work item" })) await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  view.unmount();
  vi.unstubAllGlobals();
});

test("a passed Quick visit folds before Review's first stint and expands by keyboard", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const stint = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abc",
    handoff: {
      stint: "recovery-stint",
      agent: "codex" as const,
      stoppedAt: "Done",
      unresolved: "Which format?",
      nextStep: "Approve",
    },
  };
  const snapshot = recoverySnapshot(stint);
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [summarizeStint(stint)];
  snapshot.workItems[0].stage = "review";
  snapshot.workItems[0].stages.do = {
    approved: { by: "Developer", at: "2026-10-26T12:00:00Z", commit: "abc" },
  };
  snapshot.attentionItems = deriveAttentionItems(snapshot);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ stint })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  expect(screen.queryByText(en.needsYou.developerNote)).toBeNull();
  const row = screen.getByRole("button", { name: /Do.*1 stint.*Passed/, expanded: false });
  expect(screen.queryByText(/Approved Do → Review/)).toBeNull();
  row.focus();
  const user = (await import("@testing-library/user-event")).default.setup();
  await user.keyboard("{Enter}");
  expect(await screen.findByText(/Approved Do → Review/)).toBeVisible();
  expect(row).toHaveFocus();
  expect(screen.getByRole("heading", { name: /^Review$/ })).toHaveClass(
    "text-base",
    "before:bg-border",
    "after:bg-border",
  );
  expect(within(screen.getByRole("heading", { name: /^Review$/ })).getByText("Review")).toHaveClass(
    "rounded-full",
    "bg-muted",
  );
  expect(screen.getByText(en.conversation.stageOutput.review)).toBeVisible();
  expect(screen.getByText("Developer", { exact: false })).toBeVisible();
  await user.keyboard(" ");
  expect(row).toHaveAttribute("aria-expanded", "false");
  expect(row).toHaveFocus();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("an approval without ticket counts shows its stints, and unreadable counts say so", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { summarizeStint } = await import("@stintwork/core");
  const { recoverySnapshot, recoveryStint } = await import("../recovery-test-fixtures");
  const { WorkItemDrawer } = await import("../WorkItemDrawer");
  const [item] = recoverySnapshot().workItems;
  item.workflow = "feature";
  item.stage = "review";
  item.column = "review";
  item.activeStint = null;
  item.stints = ["one", "two"].map((id) =>
    summarizeStint({ ...recoveryStint("resumed"), id, stage: "implement", status: "finished" }),
  );
  const approved = { by: "Dev", at: "2030-01-01T00:00:00Z", commit: "third" };
  item.stages = { implement: { approved } };
  const row = (name: RegExp) =>
    within(screen.getByRole("region", { name: "Conversation" })).getByRole("button", { name });
  const view = render(<WorkItemDrawer item={item} onClose={() => {}} conversation />);
  expect(row(/^Implement.*2 stints.*Passed/)).toBeVisible();
  view.unmount();
  item.stages = { implement: { approved: { ...approved, ticketCounts: { total: "two" } } } };
  render(<WorkItemDrawer item={item} onClose={() => {}} conversation />);
  expect(row(/^Implement.*Ticket count unavailable.*Passed/)).toBeVisible();
});

test("a reopen invalidates downstream gates without borrowing today's ticket counts", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  const { WorkItemDrawer } = await import("../WorkItemDrawer");
  const [item] = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/spec.md": "# First",
      ".scratch/first/issues/01-one.md": "# One\nStatus: resolved\nBlocked by: none",
      ".scratch/first/workflow.yaml": `workflow: feature
stage: implement
stages:
  spec:
    approved: { by: Dev, at: 2026-10-01, commit: first }
  tickets:
    approved: { by: Dev, at: 2026-10-02, commit: second, ticketCounts: { total: 2, resolved: 0 } }
  implement:
    approved: { by: Dev, at: 2026-10-03, commit: third }
    reopened: { by: Dev, at: 2026-10-05, commit: fifth }
  review:
    approved: { by: Dev, at: 2026-10-04, commit: fourth }
`,
    }),
    { name: "Fixture" },
  ).workItems;
  const view = render(<WorkItemDrawer item={item} onClose={() => {}} conversation />);
  const history = within(screen.getByRole("region", { name: "Conversation" }));
  expect(history.getByRole("button", { name: /Spec.*Spec produced.*Passed/ })).toBeVisible();
  expect(history.getByRole("button", { name: /Tickets.*2 tickets created.*Passed/ })).toBeVisible();
  const old = history.getByRole("button", {
    name: /Implement.*Stint history unavailable.*Stale approval/,
  });
  expect(history.getByRole("button", { name: /Review.*Stale approval/ })).toBeVisible();
  expect(history.getByRole("heading", { name: "Implement" })).toBeVisible();
  await userEvent.setup().click(old);
  expect(history.getByText("third")).toBeVisible();
  expect(history.getAllByText(en.conversation.visit.noHistory).length).toBeGreaterThan(0);
  view.unmount();
});

test("follows growth and anchors a disclosure until navigation returns to the end", async () => {
  const { act, fireEvent, render, screen, within } = await import("@testing-library/react");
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
  const summary = within(viewport).getByText(en.stints.recovery.states.resuming).closest("summary");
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
  const accepted = within(history).getByRole("button", {
    name: /Accepted memory proposal.*GLOSSARY.md/,
    expanded: false,
  });
  expect(
    within(history).getByRole("button", { name: /Rejected memory proposal.*AGENTS.md/ }),
  ).toBeVisible();
  await (await import("@testing-library/user-event")).default.setup().click(accepted);
  expect(within(history).getByText(/Developer/)).toBeVisible();
  expect(within(history).queryByRole("button", { name: /^(Accept|Reject)$/ })).toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("optimistic reply appears immediately, restores on rejection, and deduplicates on delivery", async () => {
  const { act, render, screen, within } = await import("@testing-library/react");
  const userEvent = (await import("@testing-library/user-event")).default;
  const { vi } = await import("vitest");
  const { WorkItemDrawer } = await import("../WorkItemDrawer");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const active = { ...recoveryStint("resumed"), waiting: false, events: [] };
  const item = recoverySnapshot(active).workItems[0];
  let resolve!: (response: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const user = userEvent.setup();
  const view = render(<WorkItemDrawer item={item} onClose={() => {}} conversation />);
  const input = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.type(input, "Please continue{Enter}");
  expect(input).toHaveValue("");
  expect(
    within(screen.getByRole("region", { name: en.conversation.queuedMessages })).getByText(
      "Please continue",
    ),
  ).toBeVisible();
  expect(screen.getByText(en.conversation.queuedCount(1))).toBeInTheDocument();
  const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  await act(async () =>
    resolve(new Response(JSON.stringify({ code: "finishing" }), { status: 409 })),
  );
  expect(input).toHaveValue("Please continue");
  expect(screen.getByRole("alert")).toHaveTextContent("This stint is finishing.");
  expect(
    within(screen.getByRole("region", { name: "Conversation" })).queryByText("Please continue"),
  ).not.toBeInTheDocument();
  await user.keyboard("{Enter}");
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual(first);
  expect(input).toHaveValue("");
  expect(
    within(screen.getByRole("region", { name: en.conversation.queuedMessages })).getByText(
      "Please continue",
    ),
  ).toBeVisible();
  await act(async () => resolve(new Response("{}", { status: 202 })));
  const next = {
    ...active,
    events: [{ type: "developer_message" as const, ...first, delivery: "queued" as const }],
  };
  view.rerender(
    <WorkItemDrawer item={{ ...item, activeStint: next }} onClose={() => {}} conversation />,
  );
  expect(
    within(screen.getByRole("region", { name: "Conversation" })).queryByText("Please continue"),
  ).not.toBeInTheDocument();
  view.unmount();
  fetcher.mockRestore();
});

test.each([
  [{ create: true }, "Started when the work item was created", "创建工作项时开始", false],
  [{}, "Started after Clarify was approved", "澄清已批准后自动开始", false],
  [
    { ticketResolution: { stintId: "source", tip: "abc" } },
    "Resolving merge",
    "解决合并冲突",
    false,
  ],
  [{ ticket: 1 }, "Started after ticket 01 was resolved", "工单 01 完成后自动开始", false],
  [{ resume: true }, "Started after resuming ticket 02", "继续工单 02 后开始", false],
  [
    { automaticFix: { reviewStintId: "r", reportCommit: "a", reportDigest: "d" } },
    "Started automatically after Review findings",
    "审查发现问题后自动开始",
    true,
  ],
  [
    { reReview: { fixStintId: "f" } },
    "Started after the fix was completed",
    "修复完成后开始",
    false,
  ],
  [{ reviewNote: "note" }, "Started after findings were sent back", "问题被打回后开始", true],
] as const)("stint divider explains cause %j", async (cause, english, chinese, fix) => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const { LanguageProvider } = await import("../i18n/language");
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  for (const [language, expected] of [
    ["en", english],
    ["zh-CN", chinese],
  ] as const) {
    const active = {
      ...recoveryStint("resumed"),
      stage: "spec",
      ticket: 2,
      ...(fix ? { kind: "fix" as const, findingIds: ["a"] } : {}),
      cause: { stage: "clarify", commit: "abc", ...cause },
    };
    const snapshot = recoverySnapshot(active);
    snapshot.workItems[0].workflow = "feature";
    snapshot.workItems[0].stage = "spec";
    snapshot.workItems[0].column = "spec";
    localStorage.setItem("stintwork.language", language);
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    expect(
      within(
        screen.getByRole("region", { name: language === "en" ? "Conversation" : "对话" }),
      ).getByText(expected),
    ).toBeVisible();
    view.unmount();
  }
  fetcher.mockRestore();
  localStorage.removeItem("stintwork.language");
  window.history.replaceState(null, "", "/");
});

test.each([en, (await import("../i18n/zh-CN")).zhCN])(
  "the stint divider explains its approval and model fallback",
  async (t) => {
    const { render, screen, within } = await import("@testing-library/react");
    const { Board } = await import("../Board");
    const { recoverySnapshot } = await import("../recovery-test-fixtures");
    const { LanguageProvider } = await import("../i18n/language");
    const active = {
      ...recoveryStint("resumed"),
      stage: "spec",
      cause: { stage: "clarify", commit: "abc", modelFallback: "retired", model: "default" },
    };
    const snapshot = recoverySnapshot(active);
    snapshot.workItems[0].workflow = "feature";
    snapshot.workItems[0].stage = "spec";
    snapshot.workItems[0].column = "spec";
    const { vi } = await import("vitest");
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    localStorage.setItem("stintwork.language", t === en ? "en" : "zh-CN");
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    const conversation = screen.getByRole("region", { name: t.conversation.title });
    expect(
      within(conversation).getByText(t.conversation.nextStart.cause(t === en ? "Clarify" : "澄清")),
    ).toBeVisible();
    await (await import("@testing-library/user-event")).default
      .setup()
      .click(within(conversation).getByText(t.conversation.event.fallback));
    expect(
      within(conversation).getByText(t.conversation.nextStart.fallback("retired", "default")),
    ).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem("stintwork.language");
    window.history.replaceState(null, "", "/");
  },
);

test.each([en, (await import("../i18n/zh-CN")).zhCN])(
  "ticket divider names the resolved ticket",
  async (t) => {
    const { render, screen, within } = await import("@testing-library/react");
    const { Board } = await import("../Board");
    const { recoverySnapshot } = await import("../recovery-test-fixtures");
    const { LanguageProvider } = await import("../i18n/language");
    const active = {
      ...recoveryStint("resumed"),
      stage: "implement",
      ticket: 2,
      cause: { stage: "implement", ticket: 1, commit: "abc" },
    };
    const snapshot = recoverySnapshot(active);
    snapshot.workItems[0].workflow = "feature";
    snapshot.workItems[0].stage = "implement";
    snapshot.workItems[0].column = "implement";
    const { vi } = await import("vitest");
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    localStorage.setItem("stintwork.language", t === en ? "en" : "zh-CN");
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    expect(
      within(screen.getByRole("region", { name: t.conversation.title })).getByText(
        t === en ? "Started after ticket 01 was resolved" : "工单 01 完成后自动开始",
      ),
    ).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem("stintwork.language");
    window.history.replaceState(null, "", "/");
  },
);

test.each([en, (await import("../i18n/zh-CN")).zhCN])(
  "ticket divider identifies an explicitly resumed stint",
  async (t) => {
    const { render, screen, within } = await import("@testing-library/react");
    const { Board } = await import("../Board");
    const { recoverySnapshot } = await import("../recovery-test-fixtures");
    const { LanguageProvider } = await import("../i18n/language");
    const active = {
      ...recoveryStint("resumed"),
      stage: "implement",
      ticket: 2,
      cause: { stage: "implement", ticket: 1, commit: "abc", resume: true as const },
    };
    const snapshot = recoverySnapshot(active);
    snapshot.workItems[0].workflow = "feature";
    snapshot.workItems[0].stage = "implement";
    snapshot.workItems[0].column = "implement";
    const { vi } = await import("vitest");
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    localStorage.setItem("stintwork.language", t === en ? "en" : "zh-CN");
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    expect(
      within(screen.getByRole("region", { name: t.conversation.title })).getByText(
        t === en ? "Started after resuming ticket 02" : "继续工单 02 后开始",
      ),
    ).toBeVisible();
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem("stintwork.language");
    window.history.replaceState(null, "", "/");
  },
);

test("only recorded links group Review stints within a visit, even across unrelated stints", () => {
  const base = { ...summarizeStint(recoveryStint()), stage: "review", status: "finished" as const };
  const cause = { stage: "review", commit: "same" };
  const clean = { ...base, id: "first", findings: { commit: "same", findings: [] } };
  const legacy = { ...clean, kind: "fix" as const, id: "legacy" };
  const fix = {
    ...legacy,
    id: "auto",
    cause: {
      ...cause,
      automaticFix: {
        reviewStintId: clean.id,
        reportCommit: "same",
        reportDigest: "a".repeat(64),
      },
    },
  };
  const requested = { ...legacy, id: "requested", cause: { ...cause, reviewNote: "note" } };
  const follow = (id: string, fixStintId: string) => ({
    ...base,
    id,
    cause: { ...cause, reReview: { fixStintId } },
  });
  const missing = follow("missing", fix.id);
  const retry = follow("retry", requested.id);
  const visit = reviewRounds([clean, legacy, fix, missing, requested, retry], true);
  expect(visit.rounds.map((round) => round.stints.map(({ id }) => id))).toEqual([
    ["first", "auto", "missing"],
    ["legacy"],
    ["requested", "retry"],
  ]);
  expect(reviewRounds([clean, fix, missing, requested], true).latest).toBe(missing.id);
  expect(reviewRounds([clean, fix], false).latest).toBeFalsy();
  expect(reviewRounds([missing], true).rounds[0].stints).toEqual([missing]);
});

test("check progress stays with the requested fix identified by the re-review intent", async () => {
  const { render, screen } = await import("@testing-library/react");
  const fix = {
    ...summarizeStint(recoveryStint()),
    kind: "fix" as const,
    id: "requested",
    cause: { stage: "review", commit: "same", reviewNote: "note" },
  };
  const checkExecution = {
    id: "execution",
    endedAt: null as string | null,
    startedAt: "2026-10-26T11:00:00Z",
    commit: "same",
    results: [
      {
        name: "Test",
        command: "test",
        commit: "same",
        status: "running" as const,
        durationMs: 0,
        outputExcerpt: "",
      },
    ],
  };
  const state = {
    t: en,
    item: {
      nextStart: { startId: "execution", cause: { reReview: { fixStintId: fix.id } } },
      checkExecution,
    },
  } as unknown as DrawerState;
  const view = render(<FixProgress stint={fix} state={state} linked />);
  expect(screen.getByRole("button", { name: /Checks · 0 of 1 · running Test/ })).toBeVisible();
  checkExecution.endedAt = "2026-10-26T12:00:00Z";
  view.rerender(<FixProgress stint={fix} state={state} linked />);
  expect(screen.getByText(en.conversation.reviewRound.checked)).toBeVisible();
  view.rerender(<FixProgress stint={{ ...fix, id: "other" }} state={state} linked />);
  expect(screen.getByText(en.conversation.reviewRound.checksUnknown)).toBeVisible();
});

test("a fix divider preserves the preceding Review report and shows the fix brief and handoff", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const base = {
    ...recoveryStint("resumed"),
    stage: "review",
    ticket: null,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abc",
  };
  const review = {
    ...base,
    id: "review",
    events: [
      { type: "message" as const, id: "partial", collection: "findings" as const, text: "Part 1" },
    ],
    findings: {
      commit: "abc",
      findings: null,
      error: "stint.findingsIncomplete",
      errorDetail: "Connection lost",
    },
  };
  const fix = {
    ...base,
    id: "fix",
    kind: "fix" as const,
    findingIds: ["one", "two"],
    startedAt: "2026-10-26T12:00:00Z",
    brief: { ...base.brief, prompt: "Fix brief text" },
    handoff: {
      stint: "fix",
      agent: "codex" as const,
      stoppedAt: "Fix handoff text",
      unresolved: "None",
      nextStep: "Review",
    },
    findings: { commit: "abc", findings: [] },
  };
  const snapshot = recoverySnapshot();
  snapshot.workItems[0].workflow = "feature";
  snapshot.workItems[0].stage = "review";
  snapshot.workItems[0].column = "review";
  snapshot.workItems[0].activeStint = null;
  snapshot.workItems[0].stints = [summarizeStint(review), summarizeStint(fix)];
  snapshot.workItems[0].headCommit = "new-head";
  snapshot.workItems[0].checks = [
    {
      name: "Tests",
      command: "test",
      status: "failed",
      commit: "abc",
      durationMs: 10,
      outputExcerpt: "failed",
    },
  ];
  snapshot.workItems[0].latestCheckExecution = {
    id: "execution",
    workItem: "recovery",
    commit: "abc",
    startedAt: "2026-10-26T11:30:00Z",
    endedAt: "2026-10-26T11:31:00Z",
    results: snapshot.workItems[0].checks,
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input) =>
        new Response(JSON.stringify({ stint: String(input).endsWith("/fix") ? fix : review })),
    );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const conversation = screen.getByRole("region", { name: "Conversation" });
  expect(within(conversation).getByRole("button", { name: /Fix · Review · Codex/ })).toBeVisible();
  expect(within(conversation).getByText("2 findings sent back")).toBeVisible();
  const user = (await import("@testing-library/user-event")).default.setup();
  const checkLine = within(conversation).getByRole("button", { name: /Checks · 1 failed/ });
  const fixLine = within(conversation).getByRole("button", { name: /Fix · Review · Codex/ });
  expect(
    checkLine.compareDocumentPosition(fixLine) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await user.click(checkLine);
  const checks = within(conversation).getByRole("list", { name: "Latest checks" });
  expect(checks).toHaveTextContent("Tests");
  expect(checks).toHaveTextContent("Stale");
  expect(checks).toHaveTextContent("abc");
  expect(checks).toHaveTextContent("10 ms");
  expect(checks).toHaveTextContent("Output excerpt");
  expect(within(checks).getByRole("button", { name: "Command and output: Tests" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(within(conversation).queryByText("Fix handoff text")).toBeNull();
  await user.click(within(conversation).getByRole("button", { name: "Handoff" }));
  expect(await within(conversation).findByText("Fix handoff text")).toBeVisible();
  await user.click(
    await within(conversation).findByRole("button", { name: en.conversation.fixBrief }),
  );
  expect(within(conversation).getByText("Fix brief text")).toBeVisible();
  expect(within(conversation).getAllByRole("region", { name: "Review findings" })).toHaveLength(1);
  expect(within(conversation).queryByText("Part 1")).toBeNull();
  await user.click(within(conversation).getByRole("button", { name: en.review.findings.rawReply }));
  expect(within(conversation).getByText("Part 1")).toBeVisible();
  expect(within(conversation).getByText("Connection lost")).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test.each([
  ["Bad ", "format", "Partial ", "correction"],
  ["Partial correction"],
  ["Bad format with a longer correction"],
])("an interrupted repair retains the original and the correction from %j", async (...raw) => {
  const { render, screen } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const firstRawReply = "Bad format";
  const stint = {
    ...summarizeStint(recoveryStint()),
    status: "finished" as const,
    findings: {
      commit: "abc",
      findings: null,
      error: "stint.findingsRepairFailed",
      errorDetail: "Connection lost",
      firstRawReply,
      rawReply: firstRawReply,
    },
  };
  render(
    <ReviewReport
      stint={stint}
      state={{ t: en, item: recoverySnapshot().workItems[0] }}
      current
      references={new Map()}
      raw={raw}
    />,
  );
  expect(screen.getByText(en.conversation.reviewRound.unknown)).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: en.review.findings.rawReply }));
  expect(screen.getByText(firstRawReply)).toBeVisible();
  expect(screen.getByText(raw.length === 1 ? raw[0] : "Partial correction")).toBeVisible();
  expect(screen.getByText("Connection lost")).toBeVisible();
});

test("the conversation records approval over failed checks", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const review = {
    ...recoveryStint("resumed"),
    stage: "review",
    ticket: null,
    status: "finished" as const,
  };
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "ship";
  item.column = "ship";
  item.activeStint = null;
  item.stints = [summarizeStint(review)];
  item.stages.review = {
    approved: {
      by: "Developer",
      at: "2026-10-26T12:00:00Z",
      commit: "abcdef0",
      failedChecks: { reason: "Known failure", checks: [{ name: "Test", commit: "1234567" }] },
    },
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const conversation = within(screen.getByRole("region", { name: "Conversation" }));
  const row = conversation.getByRole("button", {
    name: /Review.*Approved with failed checks/,
    expanded: false,
  });
  await (await import("@testing-library/user-event")).default.setup().click(row);
  expect(conversation.getByText("Known failure")).toBeVisible();
  expect(conversation.getByText(/Test.*1234567/)).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("automatic fix and re-review dividers identify the round", () => {
  const base = { ...recoveryStint(), stage: "review", ticket: null };
  const state = {
    workflow: builtInWorkflows.feature,
    agents: [],
    t: en,
    item: {},
  } as unknown as DrawerState;
  expect(
    segmentLabel(
      {
        ...base,
        kind: "fix",
        findingIds: ["a", "b", "c"],
        cause: {
          stage: "review",
          commit: "a",
          automaticFix: { reviewStintId: "r", reportCommit: "a", reportDigest: "d" },
        },
      },
      state,
    ),
  ).toBe("Automatic fix · Review · Codex · 3 findings");
  expect(
    segmentLabel(
      { ...base, cause: { stage: "review", commit: "a", reReview: { fixStintId: "f" } } },
      state,
    ),
  ).toBe("Re-review · Review · Codex");
});

test("a moved checkpoint offers review of the current commit in the gate", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const review = {
    ...recoveryStint("resumed"),
    stage: "review",
    ticket: null,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abc",
  };
  const snapshot = recoverySnapshot(review);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  item.column = "review";
  item.stints = [summarizeStint(review)];
  item.activeStint = null;
  item.reviewRound = { phase: "waiting", automatic: true, reason: "checkpoint-moved" };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ stint: review })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const main = screen.getByRole("main", { name: "Recovery 原文" });
  expect(within(main).getByText(en.conversation.nextStart.checkpointMoved)).toBeVisible();
  expect(
    within(main).getByRole("button", { name: en.conversation.nextStart.reviewCurrent }),
  ).toBeVisible();
  expect(within(main).queryByRole("button", { name: "Start Review stint" })).toBeNull();
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

test.each([
  ["fixing", false],
  ["checking", false],
  ["re-reviewing", false],
  ["waiting", true],
] as const)("empty conversation manual Review start during %s: %s", async (phase, visible) => {
  const { render, screen, within } = await import("@testing-library/react");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  item.column = "review";
  item.stints = [];
  item.activeStint = null;
  item.reviewRound = { phase, automatic: true };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const conversation = screen.getByRole("region", { name: "Conversation" });
  expect(!!within(conversation).queryByRole("button", { name: "Start Review stint" })).toBe(
    visible,
  );
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("a zero-height timeline remains mounted and inert until space returns", async () => {
  const { act, fireEvent, render, screen } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const callbacks = new Map<Element, (() => void)[]>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element) {
        const entries = callbacks.get(element) ?? [];
        entries.push(() => this.callback([], this as unknown as ResizeObserver));
        callbacks.set(element, entries);
      }
      disconnect() {}
    },
  );
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot()} />);
  const timeline = screen.getByRole("region", { name: "Conversation" });
  let height = 0;
  Object.defineProperty(timeline, "clientHeight", { configurable: true, get: () => height });
  timeline.scrollTop = 42;
  fireEvent.wheel(timeline, { deltaY: -1 });
  const notify = callbacks.get(timeline)?.[0];
  if (!notify) throw new Error("Missing timeline observer");
  act(notify);
  expect(timeline).toHaveAttribute("aria-hidden", "true");
  expect(timeline.inert).toBe(true);
  expect(timeline).toHaveClass("invisible");
  expect(timeline.scrollTop).toBe(42);
  height = 200;
  act(notify);
  expect(timeline).not.toHaveAttribute("aria-hidden");
  expect(timeline.inert).toBe(false);
  expect(timeline.scrollTop).toBe(42);
  view.unmount();
  fetcher.mockRestore();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("merge start appears once with expandable files", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { default: userEvent } = await import("@testing-library/user-event");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const active = {
    ...recoveryStint("resumed"),
    kind: "fix" as const,
    cause: {
      stage: "do",
      commit: "base",
      reviewNote: "review:one",
      mergeConflicts: { mainBranch: "main", mainCommit: "a".repeat(40), paths: ["code.txt"] },
    },
  };
  const snapshot = recoverySnapshot(active);
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const button = within(conversation).getByText(/Merging main at aaaaaaa/);
  expect(within(conversation).getAllByText(/Merging main at aaaaaaa/)).toHaveLength(1);
  await userEvent.setup().click(button);
  expect(within(conversation).getByText("code.txt")).toBeVisible();
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test("ended stint uses its handoff while replay is still loading", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const active = {
    ...recoveryStint("resumed"),
    events: [
      { type: "message" as const, id: "h", collection: "handoff" as const, text: "Writing" },
    ],
  };
  const snapshot = recoverySnapshot(active);
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const conversation = within(screen.getByRole("region", { name: "Conversation" }));
  expect(
    conversation.getByRole("button", { name: en.conversation.collectingHandoff }),
  ).toBeVisible();
  const ended = {
    ...active,
    status: "finished" as const,
    handoff: {
      stint: active.id,
      agent: "codex" as const,
      stoppedAt: "Done",
      unresolved: "None",
      nextStep: "Review",
    },
  };
  const next = structuredClone(snapshot);
  next.workItems[0].activeStint = null;
  next.workItems[0].stints = [summarizeStint(ended)];
  view.rerender(<Board snapshot={next} />);
  expect(conversation.getByRole("button", { name: "Handoff" })).toBeVisible();
  expect(conversation.queryByText(en.conversation.event.handoffMissing)).toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("checks linked to a fix appear once in its review round", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const fix = {
    ...recoveryStint("resumed"),
    id: "fix-checks",
    stage: "review",
    ticket: null,
    kind: "fix" as const,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abc",
  };
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "review";
  item.column = "review";
  item.activeStint = null;
  item.stints = [summarizeStint(fix)];
  const execution = {
    id: "run",
    workItem: item.slug,
    fixStintId: fix.id,
    commit: "abc",
    startedAt: "2026-10-26T11:01:00Z",
    endedAt: "2026-10-26T11:02:00Z",
    results: [
      {
        name: "Test",
        command: "test",
        commit: "abc",
        status: "passed" as const,
        durationMs: 1,
        outputExcerpt: "",
      },
    ],
  };
  item.latestCheckExecution = execution;
  item.reviewChecks = [execution];
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  render(<Board snapshot={snapshot} />);
  expect(
    within(screen.getByRole("region", { name: "Conversation" })).getAllByRole("button", {
      name: /Checks · 1 of 1 passed/,
    }),
  ).toHaveLength(1);
});

test("parallel waiting tickets retain the authorized scope in the conversation", async () => {
  const { render, screen, within } = await import("@testing-library/react");
  const { Board } = await import("../Board");
  const { ticketStintFixture } = await import("../ticket-stint-fixture");
  const { vi } = await import("vitest");
  const { snapshot, item, permission, question } = ticketStintFixture();
  item.activeStint = { ...permission, waiting: true };
  item.additionalActiveStints = [{ ...question, waiting: true }];
  item.sequence = { state: "waiting", ticket: 1 };
  item.nextStart = {
    attempts: [],
    targetStage: "implement",
    scope: { kind: "round", tickets: [1, 2] },
  } as unknown as NonNullable<typeof item.nextStart>;
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  const main = screen.getByRole("main", { name: item.title });
  expect(within(main).getAllByText(/Authorized ·/).length).toBeGreaterThan(0);
  expect(within(main).getAllByText(/Unresolved tickets ·/).length).toBeGreaterThan(0);
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
