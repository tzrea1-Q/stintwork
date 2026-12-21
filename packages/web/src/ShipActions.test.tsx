// SPDX-License-Identifier: Apache-2.0
import { createMemoryRepoFiles, indexProject, type StintSummary } from "@stintwork/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Board } from "./Board";
import { GateView } from "./GateView";
import { en } from "./i18n/en";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { ShipActions } from "./ShipActions";
import { TopBar } from "./TopBar";
import { WorkItemDrawer } from "./WorkItemDrawer";

function project() {
  return indexProject(
    createMemoryRepoFiles({
      ".scratch/first/spec.md": "# First work item",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: ship\n",
      ".scratch/first/issues/01-first.md": "# Ticket\nStatus: resolved\nBlocked by: none",
    }),
    { name: "Test" },
  );
}
const stint: StintSummary = {
  id: "review-stint",
  workItem: "first",
  stage: "review",
  ticket: null,
  agent: "codex",
  status: "finished",
  startedAt: "2026-10-10T09:00:00Z",
  endedAt: "2026-10-10T09:01:00Z",
  checkpointCommit: "a".repeat(40),
  handoff: {
    stint: "review-stint",
    agent: "codex",
    stoppedAt: "Review finished",
    unresolved: "None",
    nextStep: "Ship locally",
  },
};
beforeEach(() => {
  window.history.replaceState(null, "", "/?view=pipeline");
});

afterEach(() => {
  localStorage.removeItem(languageStorageKey);
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

test.each(["ship.running", "ship.future"])(
  "Ship refusals render known codes and retain unknown English (%s)",
  async (code) => {
    localStorage.setItem(languageStorageKey, "zh-CN");
    const reason = "A stint is running on this work item. Finish or stop it before shipping.";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ reason, reasonMessage: { code } }), { status: 409 }),
        ),
    );
    render(
      <LanguageProvider>
        <TopBar snapshot={project()} onOpenPalette={() => {}} onOpenNeedsYou={() => {}} />
        <ShipActions hasGithubRemote={false} item={project().workItems[0]} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "本地合并" }));
    expect(screen.getByRole("alert").textContent).toBe(
      code === "ship.running" ? "此工作项有正在运行的 Stint。请先结束或停止，再交付。" : reason,
    );
    await user.click(screen.getByRole("button", { name: "设置" }));
    await user.click(screen.getByRole("menuitemradio", { name: "English" }));
    expect(screen.getByRole("alert").textContent).toBe(reason);
  },
);

test("Merge locally sends a Ship action and reports the recorded commit", async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({ merged: { at: "2026-10-10T10:00:00Z", commit: "a".repeat(40) } }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  render(<ShipActions hasGithubRemote={false} item={project().workItems[0]} />);
  await user.click(screen.getByRole("button", { name: "Merge locally" }));
  expect(fetch).toHaveBeenCalledWith(
    "/api/work-items/first/ship/merge-local",
    expect.objectContaining({
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    `Shipped locally at ${"a".repeat(40)}`,
  );
  expect(screen.getByRole("button", { name: "Merge locally" })).toBeDisabled();
});

test("the dry-run conflict report lists paths and Send back reopens implementation", async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          reason: "Merge conflicts with the main branch.",
          conflicts: ["src/input.ts", "code.txt"],
        }),
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ stage: "implement", stageName: "Implement" })),
    );
  vi.stubGlobal("fetch", fetch);
  render(<ShipActions hasGithubRemote={false} item={project().workItems[0]} />);
  await user.click(screen.getByRole("button", { name: "Merge locally" }));
  const report = await screen.findByRole("region", { name: "Merge conflicts" });
  expect(
    within(report)
      .getAllByRole("listitem")
      .map((entry) => entry.textContent),
  ).toEqual(["src/input.ts", "code.txt"]);
  expect(screen.getByRole("alert")).toHaveTextContent("Merge conflicts");
  await user.click(within(report).getByRole("button", { name: "Send back" }));
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/work-items/first/ship/send-back",
    expect.objectContaining({ method: "POST" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Sent back to Implement.");
});

test.each([
  "Accept or reject every open memory proposal before shipping.",
  "A stint is running on this work item.",
  "The main checkout has uncommitted changes to files this merge touches.",
])("server refusal is shown and retry remains available: %s", async (reason) => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ reason, paths: ["code.txt"] }), { status: 409 }),
      ),
  );
  render(<ShipActions hasGithubRemote={false} item={project().workItems[0]} />);
  await user.click(screen.getByRole("button", { name: "Merge locally" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(reason);
  expect(screen.getByRole("list", { name: "Uncommitted merge paths" })).toHaveTextContent(
    "code.txt",
  );
  expect(screen.getByRole("button", { name: "Merge locally" })).toBeEnabled();
});

test("known blockers disable merging with actionable reasons", () => {
  const item = project().workItems[0];
  item.stints = [{ ...stint, status: "running" }];
  item.memoryProposals = [
    {
      kind: "memory-proposal",
      id: "proposal",
      workItem: "first",
      ticket: null,
      stintId: stint.id,
      agent: "codex",
      title: "Memory proposal",
      details: "Decide",
      raisedAt: stint.endedAt as string,
      path: "GLOSSARY.md",
      diff: "diff",
      baseCommit: "base",
      checkpointCommit: "head",
    },
  ];
  render(<ShipActions hasGithubRemote={false} item={item} />);
  expect(screen.getByRole("button", { name: "Merge locally" })).toBeDisabled();
  const reasons = screen.getByRole("list", { name: "Shipping refusals" });
  expect(reasons).toHaveTextContent("Finish or stop the running stint");
  expect(reasons).toHaveTextContent("every open memory proposal");
});

test("Ship is not Shipped until merged; the drawer then retains history, findings and checks read-only", async () => {
  const user = userEvent.setup();
  const snapshot = project();
  const item = snapshot.workItems[0];
  const board = render(<Board snapshot={snapshot} />);
  expect(
    within(screen.getByRole("region", { name: "Ship" })).getByRole("article", { name: /^first:/ }),
  ).toBeInTheDocument();
  board.unmount();
  item.merged = { at: "2026-10-10T10:00:00Z", commit: "b".repeat(40) };
  item.headCommit = item.merged.commit;
  item.stints = [
    {
      ...stint,
      findings: {
        commit: "a".repeat(40),
        findings: [
          {
            id: "finding",
            axis: "Spec",
            severity: "minor",
            path: "code.txt",
            line: 1,
            title: "Kept finding",
            body: "Finding explanation",
          },
        ],
      },
    },
  ];
  item.reviewDecisions = [
    {
      kind: "finding",
      id: "finding",
      status: "accepted",
      reason: "History verified",
      by: "You",
      at: item.merged.at,
    },
  ];
  item.checkCommands = [{ name: "Test", command: "node check.cjs" }];
  item.checks = [
    {
      name: "Test",
      command: "node check.cjs",
      commit: "a".repeat(40),
      status: "passed",
      durationMs: 12,
      outputExcerpt: "passed output",
    },
  ];
  const fetch = vi.fn(async (_url: string, _options?: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", fetch);
  const shippedBoard = render(<Board snapshot={snapshot} />);
  expect(
    within(screen.getByRole("region", { name: "Ship" })).queryByRole("article", {
      name: /^first:/,
    }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("heading", { name: "Shipped", level: 2 }));
  expect(screen.getByRole("article", { name: /^first:/ })).toBeInTheDocument();
  shippedBoard.unmount();
  render(<WorkItemDrawer item={item} onClose={() => {}} />);
  expect(screen.getByRole("region", { name: "Ship actions" })).toHaveTextContent("Shipped");
  expect(screen.getByText(item.merged.commit.slice(0, 7))).toHaveAttribute(
    "title",
    item.merged.commit,
  );
  await user.click(screen.getByRole("tab", { name: "Stints" }));
  expect(screen.getByRole("list", { name: "Stint history" })).toHaveTextContent("Review finished");
  const finding = screen.getByRole("article", { name: "Kept finding" });
  expect(finding).toHaveTextContent("Finding explanation");
  expect(finding).toHaveTextContent("History verified");
  const checks = screen.getByRole("button", { name: "Checks when shipped · 1 of 1 passing" });
  expect(checks).toHaveAttribute("aria-expanded", "false");
  await user.click(checks);
  await user.click(screen.getByRole("button", { name: "Command and output: Test" }));
  expect(screen.getByRole("list", { name: "Latest checks" })).toHaveTextContent("passed output");
  expect(screen.queryByRole("button", { name: "Merge locally" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Run checks" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Reopen Review/ })).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
});

test("a finished Review stint predating reopen asks for a new Review stint, not a finish", () => {
  const item = project().workItems[0];
  item.stage = "review";
  item.stints = [{ ...stint, findings: { commit: "a".repeat(40), findings: [] } }];
  item.stages.review = { reopened: { at: "2026-10-10T09:02:00Z" } };
  render(<GateView item={item} />);
  const conditions = screen.getByRole("list", { name: "Review gate conditions" });
  expect(within(conditions).getByText("Review is not complete").closest("li")).toHaveTextContent(
    "Blocked",
  );
  expect(within(conditions).queryByText(/Start a new Review stint/)).not.toBeInTheDocument();
  expect(
    within(conditions).queryByText("The stage stint must finish before approving."),
  ).not.toBeInTheDocument();
});

test("a successful response without a recorded merge cannot announce Shipped", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ merged: {} }))));
  render(<ShipActions hasGithubRemote={false} item={project().workItems[0]} />);
  const local = screen.getByRole("button", { name: "Merge locally" });
  await userEvent.click(local);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(/Shipped/)).toBeNull();
  expect(local).toBeEnabled();
});

test("remote Ship menu supports keyboard and returns focus on Escape", async () => {
  const user = userEvent.setup();
  render(<ShipActions item={project().workItems[0]} />);
  expect(
    screen.getByText("Pushes the branch and opens a pull request. You confirm the details first."),
  ).toBeVisible();
  const trigger = screen.getByRole("button", { name: "More ways to ship" });
  trigger.focus();
  await user.keyboard("{ArrowDown}");
  expect(await screen.findByRole("menuitem", { name: "Merge locally only" })).toBeVisible();
  expect(screen.getByText(en.review.ship.localExplanation)).toBeVisible();
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
});

test("local menu starts the merge and disables both controls while busy", async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetcher);
  render(<ShipActions item={project().workItems[0]} />);
  await user.click(screen.getByRole("button", { name: "More ways to ship" }));
  await user.click(screen.getByRole("menuitem", { name: "Merge locally only" }));
  expect(fetcher).toHaveBeenCalledWith("/api/work-items/first/ship/merge-local", expect.anything());
  expect(screen.getByRole("button", { name: "More ways to ship" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Working/ })).toBeDisabled();
});

test("shipping refusals disable both remote actions", () => {
  const item = project().workItems[0];
  item.stints = [{ ...stint, status: "running" }];
  render(<ShipActions item={item} />);
  expect(screen.getByRole("button", { name: "Create pull request" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "More ways to ship" })).toBeDisabled();
  expect(screen.getByRole("list", { name: "Shipping refusals" })).toHaveTextContent(
    "running stint",
  );
});

test.each(["merge-local", "preview-pr"] as const)(
  "%s offers conflict resolution with the selected agent",
  async (action) => {
    const user = userEvent.setup();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ reason: "Conflicts", conflicts: ["code.txt"] }), {
          status: 409,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ stage: "review", stageName: "Review", state: "starting" })),
      );
    vi.stubGlobal("fetch", fetch);
    const snapshot = project();
    snapshot.workItems[0].conflictResolutionAgent = "codex";
    render(
      <ShipActions
        item={snapshot.workItems[0]}
        mainBranch="main"
        hasGithubRemote={action !== "merge-local"}
      />,
    );
    await user.click(
      screen.getByRole("button", {
        name: action === "merge-local" ? "Merge locally" : "Create pull request",
      }),
    );
    const report = await screen.findByRole("region", { name: "Merge conflicts" });
    expect(within(report).getByText(/agent merges main/)).toBeVisible();
    await user.click(within(report).getByRole("button", { name: "Resolve with Codex" }));
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/work-items/first/ship/resolve-conflicts",
      expect.objectContaining({ method: "POST" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Conflict resolution started.");
  },
);

test("Chinese conflict report names the selected agent", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ reason: "冲突", conflicts: ["code.txt"] }), { status: 409 }),
      ),
  );
  const item = project().workItems[0];
  item.conflictResolutionAgent = "codex";
  render(
    <LanguageProvider>
      <ShipActions item={item} mainBranch="main" hasGithubRemote={false} />
    </LanguageProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "本地合并" }));
  const report = await screen.findByRole("region", { name: "合并冲突" });
  expect(
    within(report).getByText(
      "Agent 会将 main 合入此工作项并解决冲突，随后自动运行检查并复审一次。",
    ),
  ).toBeVisible();
  expect(within(report).getByRole("button", { name: "让 Codex 解决冲突" })).toBeVisible();
});

test("conflict refusal hides the redundant alert and merge action until reviewed or main commit changes", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            reason: "There are merge conflicts with the main branch.",
            reasonMessage: { code: "ship.conflicts" },
            conflicts: ["file"],
          }),
          { status: 409 },
        ),
    ),
  );
  const item = project().workItems[0];
  const view = render(
    <ShipActions item={item} mainHead={"a".repeat(40)} mainBranch="main" hasGithubRemote={false} />,
  );
  await user.click(screen.getByRole("button", { name: "Merge locally" }));
  expect(await screen.findByRole("region", { name: "Merge conflicts" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Merge locally" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  view.rerender(
    <ShipActions item={item} mainHead={"b".repeat(40)} mainBranch="main" hasGithubRemote={false} />,
  );
  expect(screen.queryByRole("region", { name: "Merge conflicts" })).toBeNull();
  expect(screen.getByRole("button", { name: "Merge locally" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Merge locally" }));
  expect(await screen.findByRole("region", { name: "Merge conflicts" })).toBeVisible();
  const updated = {
    ...item,
    stages: {
      ...item.stages,
      review: { approved: { by: "Developer", at: "2026-01-01T00:00:00Z", commit: "c".repeat(40) } },
    },
  };
  view.rerender(
    <ShipActions
      item={updated}
      mainHead={"b".repeat(40)}
      mainBranch="main"
      hasGithubRemote={false}
    />,
  );
  expect(screen.queryByRole("region", { name: "Merge conflicts" })).toBeNull();
});
