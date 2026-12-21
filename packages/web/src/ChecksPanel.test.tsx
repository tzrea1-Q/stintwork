// SPDX-License-Identifier: Apache-2.0
import type { CheckExecution, CheckResult, WorkItemChecks } from "@stintwork/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ChecksPanel } from "./ChecksPanel";

const commit = "a".repeat(40);
const commands = [{ name: "Test", command: "node test.js" }];
const result: CheckResult = {
  ...commands[0],
  commit,
  status: "passed",
  durationMs: 32,
  outputExcerpt: "proof",
};
const execution: CheckExecution = {
  id: "12345678-1234-1234-1234-123456789abc",
  workItem: "first",
  commit,
  startedAt: "2026-10-10T00:00:00Z",
  endedAt: null,
  results: [{ ...result, status: "running" }],
};
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}
function evidence(checks: CheckResult[] = [result]): WorkItemChecks {
  return { headCommit: commit, commands, checks, checkExecution: null };
}
afterEach(() => vi.unstubAllGlobals());

test.each(["pending", "running", "passed", "failed", "cancelled"] as const)(
  "panel shows %s evidence, output, duration and its commit",
  async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(evidence([{ ...result, status }]))));
    render(<ChecksPanel item={{ slug: "first" }} />);
    const list = await screen.findByRole("list", { name: "Latest checks" });
    await waitFor(() => expect(list).toHaveTextContent(status));
    expect(within(list).getByTitle(commit)).toHaveTextContent(commit.slice(0, 7));
    expect(list).toHaveTextContent("32 ms");
    const trigger = within(list).getByRole("button", { name: "Command and output: Test" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    trigger.focus();
    await userEvent.setup().keyboard("{Enter}");
    expect(await within(list).findByRole("log")).toHaveTextContent("proof");
    expect(within(list).getByText("node test.js")).toBeInTheDocument();
  },
);

test("live checks update output, offer cancellation and become stale on a new branch head", async () => {
  const user = userEvent.setup();
  const fetch = vi.fn().mockResolvedValue(reply(evidence()));
  vi.stubGlobal("fetch", fetch);
  const view = render(
    <ChecksPanel
      item={{
        slug: "first",
        checks: execution.results,
        checkExecution: execution,
        headCommit: commit,
      }}
    />,
  );
  await screen.findByText("running");
  expect(screen.getByRole("button", { name: "Run checks" })).toBeDisabled();
  view.rerender(
    <ChecksPanel
      item={{
        slug: "first",
        checks: [{ ...execution.results[0], outputExcerpt: "streamed before completion" }],
        checkExecution: execution,
        headCommit: commit,
      }}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Command and output: Test" }));
  expect(screen.getByRole("log")).toHaveTextContent("streamed before completion");
  fetch.mockImplementation(async (_url, options) =>
    options?.method === "POST" ? reply({ execution }, 202) : reply(evidence()),
  );
  await user.click(screen.getByRole("button", { name: "Cancel checks" }));
  expect(fetch).toHaveBeenCalledWith("/api/work-items/first/checks/cancel", { method: "POST" });
  view.rerender(
    <ChecksPanel
      item={{
        slug: "first",
        checks: [{ ...result, status: "cancelled" }],
        checkExecution: null,
        headCommit: "b".repeat(40),
      }}
    />,
  );
  expect(screen.getByText("Stale", { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Cancel checks" })).not.toBeInTheDocument();
});

test("starting checks sends an explicit action and displays active evidence", async () => {
  const user = userEvent.setup();
  let active = false;
  const fetch = vi.fn().mockImplementation(async (_url, options) => {
    if (options?.method === "POST") {
      active = true;
      return reply({ execution }, 202);
    }
    return reply(
      active ? { ...evidence(execution.results), checkExecution: execution } : evidence([]),
    );
  });
  vi.stubGlobal("fetch", fetch);
  render(<ChecksPanel item={{ slug: "first" }} />);
  await screen.findByText("No check evidence yet.");
  await user.click(screen.getByRole("button", { name: "Run checks" }));
  expect(fetch).toHaveBeenCalledWith("/api/work-items/first/checks", { method: "POST" });
  expect(await screen.findByText("running")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel checks" })).toBeEnabled();
});

test("checks use core freshness: bookkeeping stays fresh, code changes show the evidence commit", async () => {
  const body = {
    ...evidence(),
    headCommit: "b".repeat(40),
    evidenceChangedPaths: {
      [commit]: [".scratch/first/review.yaml", ".scratch/first/workflow.yaml"],
    },
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(body)));
  const view = render(<ChecksPanel item={{ slug: "first" }} />);
  await screen.findByText("passed");
  expect(screen.queryByText(/Stale/)).not.toBeInTheDocument();
  view.rerender(
    <ChecksPanel
      item={{ slug: "first", ...body, evidenceChangedPaths: { [commit]: ["src/example.ts"] } }}
    />,
  );
  const list = screen.getByRole("list", { name: "Latest checks" });
  expect(list).toHaveTextContent("Stale");
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  expect(within(list).getByTitle(commit)).toHaveTextContent(commit.slice(0, 7));
});

test("a comparison fetched for an older head cannot keep new-head check evidence fresh", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(reply({ ...evidence(), evidenceChangedPaths: { [commit]: [] } })),
  );
  const view = render(<ChecksPanel item={{ slug: "first" }} />);
  await screen.findByText("passed");
  expect(screen.queryByText(/Stale/)).not.toBeInTheDocument();
  view.rerender(<ChecksPanel item={{ slug: "first", headCommit: "new head" }} />);
  expect(screen.getByRole("list", { name: "Latest checks" })).toHaveTextContent(
    `Stale${commit.slice(0, 7)}`,
  );
});

test("empty configuration and server errors do not present passing checks", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ ...evidence([]), commands: [] })));
  const view = render(<ChecksPanel item={{ slug: "first" }} />);
  await screen.findByText("No checks configured.");
  expect(screen.getByRole("button", { name: "Run checks" })).toBeDisabled();
  vi.mocked(fetch).mockResolvedValue(reply({ reason: "No worktree" }, 409));
  view.rerender(<ChecksPanel item={{ slug: "second" }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("No worktree");
});

test("action failures are visible and leave retry enabled", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementation(async (_url, options) =>
        options?.method === "POST"
          ? reply({ reason: "Commit worktree changes first" }, 409)
          : reply(evidence([])),
      ),
  );
  render(<ChecksPanel item={{ slug: "first" }} />);
  await screen.findByText("No check evidence yet.");
  await user.click(screen.getByRole("button", { name: "Run checks" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Commit worktree changes first");
  expect(screen.getByRole("button", { name: "Run checks" })).toBeEnabled();
});

test("summarizes passing checks and keeps failed output available", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      reply({
        ...evidence([result, { ...result, name: "Lint", status: "failed" }]),
        commands: [...commands, { ...commands[0], name: "Lint" }],
      }),
    ),
  );
  render(<ChecksPanel item={{ slug: "first" }} />);
  const progress = await screen.findByRole("progressbar", { name: "1 of 2 passing" });
  expect(progress).toHaveAttribute("aria-valuenow", "1");
  expect(screen.getByText("failed")).toBeVisible();
  expect(screen.getByText("proof")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Command and output: Lint" }));
  expect(screen.getByRole("log", { name: "Output: Lint" })).toHaveTextContent("proof");
});

test("a renamed command cannot count an earlier pass, and unconfigured checks stay distinct", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      reply({
        ...evidence(),
        commands: [{ name: "Test", command: "node other.js" }],
      }),
    ),
  );
  render(<ChecksPanel item={{ slug: "first" }} />);
  expect(await screen.findByText("Not yet run")).toBeVisible();
  expect(screen.getByText("Not in the current configuration")).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
});

test("late output cannot cross same-commit reruns and missing or partial logs are labeled", async () => {
  const user = userEvent.setup();
  let resolveFirst!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  const fetch = vi.fn(async (path: string) => {
    if (!path.includes("/output?")) return reply(evidence());
    if (path.endsWith("execution=first")) return first;
    if (path.endsWith("execution=second")) return new Response("part");
    return new Response("Not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  const panel = (id: string) => (
    <ChecksPanel
      item={{
        slug: "first",
        headCommit: commit,
        checkCommands: commands,
        checks: [
          {
            ...result,
            executionId: id,
            outputLength: 10,
            outputExcerpt: id,
          },
        ],
      }}
    />
  );
  const view = render(panel("first"));
  const trigger = () => screen.getByRole("button", { name: "Command and output: Test" });
  await user.click(trigger());
  await screen.findByText("Loading output…");
  view.rerender(panel("second"));
  expect(trigger()).toHaveAttribute("aria-expanded", "false");
  await user.click(trigger());
  resolveFirst(new Response("earlier output"));
  expect(await screen.findByText("Partial output")).toBeVisible();
  expect(screen.getByRole("log")).toHaveTextContent("part");
  expect(screen.queryByText("earlier output")).toBeNull();
  view.rerender(panel("third"));
  await user.click(trigger());
  expect(await screen.findByText("Full output unavailable.")).toBeVisible();
  expect(screen.getByRole("log")).toHaveTextContent("third");
  expect(screen.queryByText("part")).toBeNull();
});

test.each([
  ["legacy output", undefined, "Recorded output · completeness unknown"],
  ["", 0, "No command output recorded."],
] as const)(
  "distinguishes recorded output %j from a verified full log",
  async (text, outputLength, label) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path.includes("/output?")
          ? new Response(text)
          : reply(
              evidence([
                { ...result, executionId: execution.id, outputExcerpt: text, outputLength },
              ]),
            ),
      ),
    );
    render(<ChecksPanel item={{ slug: "first" }} />);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Command and output: Test" }));
    expect(await screen.findByText(label)).toBeVisible();
    expect(screen.queryByText("Full output: Test")).toBeNull();
  },
);

test("shipped checks fold fresh evidence and warn for missing results", async () => {
  const item = {
    slug: "first",
    merged: { at: "2026-12-20T00:00:00Z", commit: "merge" },
    headCommit: "merge",
    checkCommands: [...commands, { name: "Lint", command: "lint" }],
    checks: [{ ...result, durationMs: 1426939 }],
  };
  const view = render(<ChecksPanel item={item} />);
  const disclosure = screen.getByRole("button", { name: /Checks when shipped.*1 of 2 passing/ });
  expect(disclosure).toHaveAttribute("aria-expanded", "false");
  expect(within(disclosure).getByRole("img", { name: "Warning" })).toBeInTheDocument();
  await userEvent.setup().click(disclosure);
  expect(screen.getByText("Not yet run")).toBeVisible();
  expect(screen.getByText("23 min 47 s")).toBeVisible();
  expect(screen.queryByText("Stale")).toBeNull();
  expect(screen.queryByText("Current")).toBeNull();
  view.rerender(<ChecksPanel item={{ ...item, checkCommands: commands }} />);
  expect(screen.queryByRole("img", { name: "Warning" })).toBeNull();
});
