// SPDX-License-Identifier: Apache-2.0
import {
  type CheckExecution,
  createMemoryRepoFiles,
  deriveAttentionItems,
  foldStintLog,
  indexProject,
  type ProjectSnapshot,
  type ReviewFindings,
  type StintLogEntry,
  type StintLogEvent,
  summarizeStint,
} from "@stintwork/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  attentionProfile,
  attentionSnapshot,
  loginAttentionProfile,
  mixedAttentionSnapshot,
} from "./attention-test-fixtures";
import { LanguageProvider, languageStorageKey, useLanguage } from "./i18n/language";
import { readSnapshot, useProjectSnapshot } from "./useProjectSnapshot";
import { Board } from "./Board";
import { motionBoardSnapshot, moveMotionCard } from "../e2e/motion-board.fixture";
import { WorkItemDrawer } from "./WorkItemDrawer";

const snapshot = indexProject(createMemoryRepoFiles({ ".scratch/board/spec.md": "# Pipeline" }), {
  name: "Stintwork",
});

test("validates review round counts and fix-limit reason", () => {
  const value = structuredClone(snapshot);
  value.workItems[0].reviewRound = {
    phase: "waiting",
    automatic: true,
    reason: "fix-limit",
    findings: 2,
    followUps: 1,
    automaticFixes: 3,
  };
  expect(readSnapshot(value).workItems[0].reviewRound).toEqual(value.workItems[0].reviewRound);
  value.workItems[0].reviewRound.automaticFixes = -1;
  expect(() => readSnapshot(value)).toThrow();
});

test.each([
  ["en", "Project request failed (503)."],
  ["zh-CN", "项目请求失败（503）。"],
])("project HTTP failures use the %s catalog", async (language, expected) => {
  localStorage.setItem(languageStorageKey, language);
  vi.mocked(fetch).mockResolvedValue({ ok: false, status: 503 } as Response);
  const { result } = renderHook(useProjectSnapshot, { wrapper: LanguageProvider });
  await waitFor(() => expect(result.current.error).toBe(expected));
  localStorage.removeItem(languageStorageKey);
});

test.each([
  [
    "en",
    "Could not reach the project server.",
    "The project server returned an invalid snapshot.",
    "Project request timed out.",
  ],
  ["zh-CN", "无法连接项目服务器。", "项目服务器返回的快照无效。", "项目请求超时。"],
])(
  "%s project network, malformed response and timeout states are localized",
  async (language, unreachable, invalid, timeout) => {
    localStorage.setItem(languageStorageKey, language);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const network = renderHook(useProjectSnapshot, { wrapper: LanguageProvider });
    await waitFor(() => expect(network.result.current.error).toBe(unreachable));
    network.unmount();
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{"));
    const malformed = renderHook(useProjectSnapshot, { wrapper: LanguageProvider });
    await waitFor(() => expect(malformed.result.current.error).toBe(invalid));
    malformed.unmount();
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const pending = renderHook(useProjectSnapshot, { wrapper: LanguageProvider });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(pending.result.current.error).toBe(timeout);
    pending.unmount();
    localStorage.removeItem(languageStorageKey);
  },
);

test("a displayed project failure follows language changes without reconnecting", async () => {
  localStorage.setItem(languageStorageKey, "en");
  vi.mocked(fetch).mockResolvedValue({ ok: false, status: 503 } as Response);
  const { result } = renderHook(() => ({ ...useProjectSnapshot(), ...useLanguage() }), {
    wrapper: LanguageProvider,
  });
  await waitFor(() => expect(result.current.error).toBe("Project request failed (503)."));
  act(() => result.current.setLanguage("zh-CN"));
  expect(result.current.error).toBe("项目请求失败（503）。");
  expect(fetch).toHaveBeenCalledOnce();
  expect(TestSocket.instances).toHaveLength(1);
  localStorage.removeItem(languageStorageKey);
});

test("accepts the motion board fixture on HTTP and live updates", async () => {
  const { snapshot, template } = motionBoardSnapshot();
  vi.mocked(fetch).mockResolvedValue(response(snapshot));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot?.workItems[0]?.slug).toBe("motion-0"));
  if (!result.current.snapshot) throw new Error("Missing accepted snapshot");
  const board = render(<Board snapshot={result.current.snapshot} />);
  expect(board.container.querySelector('[data-work-item="motion-0"]')).toBeInTheDocument();
  moveMotionCard(snapshot, 0, "tickets");
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  expect(result.current.snapshot?.workItems[0].column).toBe("tickets");
  snapshot.workItems.push({ ...structuredClone(template), slug: "motion-arrival", column: "spec" });
  snapshot.milestones
    .find((milestone) => milestone.id === "active")
    ?.workItemSlugs.push("motion-arrival");
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  expect(result.current.snapshot?.workItems).toHaveLength(61);
  for (let index = 1; index <= 13; index++) moveMotionCard(snapshot, index, "tickets");
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  expect(result.current.snapshot?.workItems[13].column).toBe("tickets");
  moveMotionCard(snapshot, 14, "tickets");
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  expect(result.current.snapshot?.workItems[14].column).toBe("tickets");
});

test("accepts preparation failures in HTTP and live snapshots", async () => {
  const next = attentionSnapshot([]);
  next.workItems[0].stints[0].status = "preparation-failed";
  next.workItems[0].activeStint = null;
  vi.mocked(fetch).mockResolvedValue(response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot({ ...next, branch: "updated" }));
  expect(result.current.snapshot?.branch).toBe("updated");
});

test.each([false, true])(
  "checkpoint warnings (%s committed) survive snapshots and live ended entries and immediately raise attention",
  async (committed) => {
    const initial = attentionSnapshot([]);
    initial.workItems[0].riskyPaths = [];
    vi.mocked(fetch).mockResolvedValue(response(initial));
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(initial));
    const entry: StintLogEntry = {
      type: "ended",
      at: "2026-10-09T11:00:00Z",
      status: "finished",
      checkpointWarnings: [
        committed
          ? {
              path: ".env",
              reasons: ["likely-secret"],
              excluded: false,
              committed: true,
              commits: ["a".repeat(40)],
            }
          : { path: ".env", reasons: ["likely-secret"], excluded: true },
      ],
    };
    act(() =>
      TestSocket.instances[0].onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: "stint",
          workItem: "first",
          sequence: 1,
          entry,
        }),
      }),
    );
    expect(result.current.snapshot?.workItems[0].stints[0].checkpointWarnings).toEqual(
      entry.checkpointWarnings,
    );
    expect(result.current.snapshot?.attentionItems[0]).toMatchObject({
      kind: "checkpoint-warning",
      warnings: entry.checkpointWarnings,
    });
    const persisted = result.current.snapshot as ProjectSnapshot;
    act(() => TestSocket.instances[0].sendSnapshot(persisted));
    expect(result.current.snapshot).toEqual(persisted);
    expect(result.current.connection).toBe("live");
  },
);

test("Review evidence and open memory proposals survive HTTP and live snapshots, blocking the gate", async () => {
  const next = structuredClone(snapshot);
  const item = next.workItems[0];
  item.stage = "review";
  item.riskyPaths = [];
  item.column = "review";
  item.headCommit = "head";
  item.checkCommands = [];
  item.evidenceChangedPaths = { reviewed: [".scratch/board/review.yaml"] };
  item.stints = [
    {
      id: "review",
      workItem: "board",
      stage: "review",
      ticket: null,
      agent: "codex",
      status: "finished",
      startedAt: "2026-10-10T10:00:00Z",
      endedAt: "2026-10-10T10:01:00Z",
      checkpointCommit: "head",
      handoff: null,
      findings: { commit: "reviewed", findings: [] },
    },
  ];
  const proposal = {
    kind: "memory-proposal" as const,
    id: "proposal",
    workItem: "board",
    ticket: null,
    stintId: "review",
    agent: "codex",
    title: "Memory proposal",
    details: "Decide",
    raisedAt: "2026-10-10T10:01:00Z",
    path: "GLOSSARY.md",
    diff: "diff",
    baseCommit: "base",
    checkpointCommit: "head",
  };
  item.memoryProposals = [proposal];
  next.attentionItems = deriveAttentionItems(next);
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  expect(result.current.snapshot?.attentionItems).toEqual([proposal]);
  const accepted = structuredClone(next);
  accepted.workItems[0].memoryProposals = [];
  accepted.attentionItems = deriveAttentionItems(accepted);
  act(() => TestSocket.instances[0].sendSnapshot(accepted));
  expect(result.current.snapshot).toEqual(accepted);
  expect(result.current.snapshot?.attentionItems).toContainEqual(
    expect.objectContaining({ kind: "gate-ready", stage: "review" }),
  );
});

test.each([
  { evidenceChangedPaths: { reviewed: "not paths" } },
  { evidenceChangedPaths: { reviewed: [1] } },
  { evidenceChangedPaths: [] },
  { checkCommands: [{ name: "Test", command: 1 }] },
  { reviewEvidenceError: 1 },
])(
  "rejects malformed Review evidence fields without replacing the snapshot: %j",
  async (fields) => {
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
    act(() =>
      TestSocket.instances[0].onmessage?.({
        data: JSON.stringify({ ...snapshot, workItems: [{ ...snapshot.workItems[0], ...fields }] }),
      }),
    );
    expect(result.current.snapshot).toEqual(snapshot);
    expect(result.current.connection).toBe("reconnecting");
  },
);

test.each<ReviewFindings>([
  { commit: "reviewed", findings: [] },
  {
    commit: "reviewed",
    findings: [
      {
        id: "stint:1",
        axis: "Spec",
        severity: "major",
        path: "file.ts",
        line: 1,
        title: "Limit",
        body: "Missing limit.",
      },
    ],
  },
  { commit: "reviewed", findings: null, error: "Malformed reply", rawReply: "Raw text" },
])(
  "live Review evidence is retained, reloaded over HTTP, and malformed evidence is rejected: %j",
  async (findings) => {
    const next = mixedAttentionSnapshot(loginAttentionProfile);
    vi.mocked(fetch).mockImplementation(async () => response(next));
    const { result, unmount } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(next));
    act(() => TestSocket.instances[0].sendSnapshot(next));
    act(() =>
      TestSocket.instances[0].onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: "stint",
          workItem: "first",
          sequence: 1,
          entry: { type: "ended", at: "2026-10-10T10:00:00Z", status: "finished", findings },
        }),
      }),
    );
    expect(result.current.snapshot?.workItems[0].stints[0].findings).toEqual(findings);
    expect(result.current.connection).toBe("live");
    const ended = result.current.snapshot as ProjectSnapshot;
    unmount();
    vi.mocked(fetch).mockImplementation(async () => response(ended));
    const reloaded = renderHook(useProjectSnapshot);
    await waitFor(() => expect(reloaded.result.current.snapshot).toEqual(ended));
    const malformed = structuredClone(ended);
    malformed.workItems[0].stints[0].findings = { commit: "reviewed", findings: null };
    act(() => TestSocket.instances.at(-1)?.sendSnapshot(malformed));
    expect(reloaded.result.current.snapshot).toEqual(ended);
    expect(reloaded.result.current.connection).toBe("reconnecting");
  },
);

class TestSocket {
  static instances: TestSocket[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: URL) {
    TestSocket.instances.push(this);
  }
  sendSnapshot(next: ProjectSnapshot) {
    this.onmessage?.({ data: JSON.stringify(next) });
  }
}

function response(next = snapshot) {
  return new Response(JSON.stringify(next));
}

test("HTTP and live snapshots accept project workflow ids, stages and gate attention", async () => {
  const next = indexProject(
    createMemoryRepoFiles({
      ".stintwork/workflows/team.yaml": JSON.stringify({
        id: "team",
        name: "Team",
        defaultAgent: "codex",
        stages: [
          { id: "build", name: "Build", column: "implement", skill: "/implement", gate: "manual" },
          { id: "deliver", name: "Deliver", column: "ship", skill: null, gate: "merge" },
        ],
      }),
      ".scratch/example/spec.md": "# Example",
      ".scratch/example/workflow.yaml": "workflow: team\nstage: build\n",
      ".scratch/example/issues/01-build.md": "# Build\nStatus: resolved\nBlocked by: none",
    }),
    { name: "Fixture" },
  );
  vi.mocked(fetch).mockResolvedValueOnce(response(next));
  const { result } = renderHook(() => useProjectSnapshot());
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  expect(next.attentionItems[0]).toMatchObject({ kind: "gate-ready", stage: "build" });
  const shippedStage = structuredClone(next);
  shippedStage.workItems[0].stage = "deliver";
  shippedStage.workItems[0].column = "ship";
  shippedStage.attentionItems = [];
  act(() => TestSocket.instances.at(-1)?.sendSnapshot(shippedStage));
  expect(result.current.snapshot).toEqual(shippedStage);
});

beforeEach(() => {
  TestSocket.instances = [];
  vi.stubGlobal("WebSocket", TestSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async () => response()),
  );
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("an open GitHub drawer applies refreshed live evidence and clears pending state", async () => {
  const initial = structuredClone(snapshot);
  const item = initial.workItems[0];
  item.github = {
    repository: "github/gh-aw",
    repositoryId: "R",
    issueId: "I",
    number: 1433,
    url: "https://github.com/github/gh-aw/issues/1433",
    complete: false,
  };
  const updated = structuredClone(initial);
  updated.workItems[0].tickets = [1472, 1473, 1474, 1475].map((number) => ({
    number,
    slug: `github-${number}`,
    title: `Ticket ${number}`,
    status: "cancelled",
    body: "",
    path: `https://github.com/github/gh-aw/issues/${number}`,
    blockedBy: [],
    blocked: false,
    resolved: false,
    comments: [],
  }));
  if (updated.workItems[0].github) updated.workItems[0].github.complete = true;
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockImplementation((input) =>
    input === "/api/project"
      ? Promise.resolve(response(initial))
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  function Drawer() {
    const { snapshot: current } = useProjectSnapshot();
    return current && <WorkItemDrawer item={current.workItems[0]} onClose={() => {}} />;
  }
  render(
    <LanguageProvider>
      <Drawer />
    </LanguageProvider>,
  );
  const button = await screen.findByRole("button", { name: "Refresh GitHub evidence" });
  await userEvent.click(button);
  expect(button).toBeDisabled();
  act(() => TestSocket.instances[0].sendSnapshot(updated));
  vi.mocked(fetch).mockResolvedValue(response(updated));
  await act(async () => finish(response(updated)));
  expect(button).toBeEnabled();
  await userEvent.click(screen.getByRole("tab", { name: "Tickets" }));
  const ticket = screen.getByRole("button", { name: /1472 · Ticket 1472/i });
  expect(ticket).toHaveTextContent(/cancelled/i);
});

test("a finished GitHub refresh reloads the snapshot when no live update arrives", async () => {
  const initial = structuredClone(snapshot);
  initial.workItems[0].github = {
    repository: "github/gh-aw",
    repositoryId: "R",
    issueId: "I",
    number: 1433,
    url: "https://github.com/github/gh-aw/issues/1433",
    complete: false,
  };
  const updated = structuredClone(initial);
  updated.workItems[0].tickets = [
    {
      number: 1472,
      slug: "github-1472",
      title: "Refreshed ticket",
      status: "cancelled",
      body: "",
      path: "https://github.com/github/gh-aw/issues/1472",
      blockedBy: [],
      blocked: false,
      resolved: false,
      comments: [],
    },
  ];
  let projectReads = 0;
  vi.mocked(fetch).mockImplementation(async (input) =>
    input === "/api/project" ? response(projectReads++ ? updated : initial) : response(updated),
  );
  function Drawer() {
    const { snapshot: current } = useProjectSnapshot();
    return current && <WorkItemDrawer item={current.workItems[0]} onClose={() => {}} />;
  }
  render(
    <LanguageProvider>
      <Drawer />
    </LanguageProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Refresh GitHub evidence" }));
  await userEvent.click(screen.getByRole("tab", { name: "Tickets" }));
  expect(await screen.findByText(/1472 · Refreshed ticket/i)).toBeInTheDocument();
  expect(screen.getByText(/cancelled/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
  expect(screen.getByRole("button", { name: "Refresh GitHub evidence" })).toBeEnabled();
});

test("HTTP and live snapshots accept an advanced stage with a stale local approval", async () => {
  const initial = indexProject(
    createMemoryRepoFiles({
      ".scratch/board/spec.md": "# Pipeline",
      ".scratch/board/workflow.yaml": "workflow: feature\nstage: spec\n",
    }),
    { name: "Stintwork" },
  );
  const advanced = structuredClone(initial);
  advanced.workItems[0].stage = "tickets";
  advanced.workItems[0].column = "tickets";
  advanced.workItems[0].stages.spec = {
    approved: {
      by: "You",
      at: "2026-10-13T10:00:00Z",
      commit: "head",
      state: "stale",
      stateReason: "head-changed",
    },
  };
  vi.mocked(fetch).mockResolvedValue(response(advanced));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(advanced));
  act(() => TestSocket.instances[0].sendSnapshot(initial));
  expect(result.current.snapshot).toEqual(initial);
  act(() => TestSocket.instances[0].sendSnapshot(advanced));
  expect(result.current.snapshot).toEqual(advanced);
  expect(result.current.connection).toBe("live");

  const mismatched = structuredClone(advanced);
  mismatched.workItems[0].column = "spec";
  act(() => TestSocket.instances[0].sendSnapshot(mismatched));
  expect(result.current.snapshot).toEqual(advanced);
  expect(result.current.connection).toBe("reconnecting");
});

test("reads the initial project and replaces it with live snapshots", async () => {
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  expect(fetch).toHaveBeenCalledWith(
    "/api/project",
    expect.objectContaining({ cache: "no-store" }),
  );
  expect(TestSocket.instances[0].url.pathname).toBe("/api/live");
  expect(TestSocket.instances[0].url.protocol).toBe("ws:");
  act(() => TestSocket.instances[0].sendSnapshot({ ...snapshot, branch: "changed" }));
  expect(result.current.snapshot?.branch).toBe("changed");
  expect(result.current.connection).toBe("live");
});

test("check frames update commit-scoped evidence without reconnecting or discarding the project", async () => {
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  const execution: CheckExecution = {
    id: "12345678-1234-1234-1234-123456789abc",
    workItem: "board",
    commit: "a".repeat(40),
    startedAt: "2026-10-10T00:00:00Z",
    endedAt: null,
    results: [
      {
        name: "test",
        command: "npm run test",
        commit: "a".repeat(40),
        status: "running",
        durationMs: 0,
        outputExcerpt: "streamed",
      },
    ],
  };
  act(() =>
    TestSocket.instances[0].onmessage?.({ data: JSON.stringify({ type: "checks", execution }) }),
  );
  expect(result.current.snapshot?.workItems[0].checks).toEqual(execution.results);
  expect(result.current.snapshot?.workItems[0].checkExecution).toEqual(execution);
  expect(result.current.connection).toBe("live");
  expect(TestSocket.instances[0].close).not.toHaveBeenCalled();
});

test.each([attentionProfile, loginAttentionProfile])(
  "mixed attention kinds load over HTTP and live snapshots with availability $availability",
  async (profile) => {
    const next = mixedAttentionSnapshot(profile);
    vi.mocked(fetch).mockImplementation(async () => response(next));
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(next));
    act(() => TestSocket.instances[0].sendSnapshot(next));
    expect(result.current.connection).toBe("live");
    const answered = structuredClone(next);
    answered.workItems[1].stints[0].handoffAnswer = { at: "2026-10-09T12:00:00Z", note: null };
    answered.attentionItems = deriveAttentionItems(answered);
    act(() => TestSocket.instances[0].sendSnapshot(answered));
    expect(result.current.snapshot?.attentionItems.map(({ kind }) => kind)).toEqual([
      "permission",
      "gate-ready",
      ...(profile.availability?.kind === "login-required" ? ["login-required"] : []),
    ]);
    expect(result.current.connection).toBe("live");
    expect(TestSocket.instances[0].close).not.toHaveBeenCalled();
  },
);

test.each([
  { workItem: "first" },
  { ticket: 1 },
  { stintId: "stint" },
  { agent: null },
  { loginCommand: undefined },
  { loginCommand: 42 },
  { loginCommand: " " },
  { kind: "unknown" },
])("malformed login attention (%j) cannot replace the last valid snapshot", async (fields) => {
  const next = mixedAttentionSnapshot(loginAttentionProfile);
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  const login = next.attentionItems.find(({ kind }) => kind === "login-required");
  act(() =>
    TestSocket.instances[0].onmessage?.({
      data: JSON.stringify({ ...next, attentionItems: [{ ...login, ...fields }] }),
    }),
  );
  expect(result.current.snapshot).toEqual(next);
  expect(result.current.connection).toBe("reconnecting");
});

test("a live stint ending preserves gate, handoff and agent-wide login attention while replacing its permission", async () => {
  const next = mixedAttentionSnapshot(loginAttentionProfile);
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot(next));
  act(() =>
    TestSocket.instances[0].onmessage?.({
      data: JSON.stringify({
        type: "stint",
        stintId: "stint",
        workItem: "first",
        sequence: 1,
        entry: {
          type: "ended",
          at: "2026-10-09T12:00:00Z",
          status: "finished",
          handoff: {
            stint: "stint",
            agent: loginAttentionProfile.id,
            stoppedAt: "Export written.",
            unresolved: "Which separator?",
            nextStep: "Choose the separator.",
          },
        },
      }),
    }),
  );
  const items = result.current.snapshot?.attentionItems;
  expect(items?.slice(0, 3)).toEqual(
    next.attentionItems.filter(({ kind }) => kind !== "permission"),
  );
  expect(items?.[3]).toMatchObject({ kind: "handoff-unresolved", id: "handoff-unresolved:stint" });
  expect(result.current.connection).toBe("live");
  expect(TestSocket.instances[0].close).not.toHaveBeenCalled();
});

test("gates without stint evidence accept nullable sources over HTTP and live snapshots", async () => {
  const next = mixedAttentionSnapshot();
  next.workItems[1].stints = [];
  next.attentionItems = deriveAttentionItems(next);
  expect(next.attentionItems[0]).toMatchObject({
    kind: "gate-ready",
    stintId: null,
    agent: null,
    raisedAt: "1970-01-01T00:00:00.000Z",
  });
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot(next));
  expect(result.current.connection).toBe("live");
});

test.each([{ stage: "unknown" }, { agent: 42 }, { stintId: 42 }, { ticket: 1 }])(
  "malformed gate attention (%j) cannot replace the last valid snapshot",
  async (fields) => {
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
    const malformed = mixedAttentionSnapshot();
    const gate = malformed.attentionItems.find(({ kind }) => kind === "gate-ready");
    act(() =>
      TestSocket.instances[0].onmessage?.({
        data: JSON.stringify({ ...malformed, attentionItems: [{ ...gate, ...fields }] }),
      }),
    );
    expect(result.current.snapshot).toEqual(snapshot);
    expect(result.current.connection).toBe("reconnecting");
  },
);

test.each([null, "Use CSV."])(
  "unresolved handoffs load from HTTP and live snapshots, and a persisted answer (%s) removes them",
  async (note) => {
    const next = attentionSnapshot([]);
    const item = next.workItems[0];
    item.activeStint = null;
    item.stints[0] = {
      ...item.stints[0],
      status: "finished",
      endedAt: "2026-10-09T11:00:00Z",
      handoff: {
        stint: "stint",
        agent: "custom-agent",
        stoppedAt: "Export written.",
        unresolved: "Which format?",
        nextStep: "Choose the format.",
      },
    };
    next.attentionItems = deriveAttentionItems(next);
    vi.mocked(fetch).mockImplementation(async () => response(next));
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(next));
    act(() => TestSocket.instances[0].sendSnapshot(next));
    expect(result.current.connection).toBe("live");
    const answered = structuredClone(next);
    answered.workItems[0].stints[0].handoffAnswer = { at: "2026-10-09T12:00:00Z", note };
    answered.attentionItems = deriveAttentionItems(answered);
    act(() => TestSocket.instances[0].sendSnapshot(answered));
    expect(result.current.snapshot?.attentionItems).toEqual([]);
    expect(result.current.connection).toBe("live");
    expect(TestSocket.instances[0].close).not.toHaveBeenCalled();
  },
);

test("malformed handoff answer data cannot replace the last valid snapshot", async () => {
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  const malformed = attentionSnapshot([]);
  malformed.workItems[0].stints[0].handoffAnswer = { at: "not a time", note: "Use CSV." };
  act(() => TestSocket.instances[0].sendSnapshot(malformed));
  expect(result.current.snapshot).toEqual(snapshot);
  expect(result.current.connection).toBe("reconnecting");
});

test.each([{ details: 42 }, { raisedAt: "not a time" }, { kind: "unknown" }])(
  "malformed handoff attention (%j) cannot replace the last valid snapshot",
  async (fields) => {
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
    const original = attentionSnapshot();
    act(() =>
      TestSocket.instances[0].onmessage?.({
        data: JSON.stringify({
          ...original,
          attentionItems: [
            { ...original.attentionItems[0], kind: "handoff-unresolved", ...fields },
          ],
        }),
      }),
    );
    expect(result.current.snapshot).toEqual(snapshot);
    expect(result.current.connection).toBe("reconnecting");
  },
);

test("stint messages share the snapshot connection, merge chunks and finish without reconnecting", async () => {
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  const socket = TestSocket.instances[0];
  act(() => socket.sendSnapshot(snapshot));
  const send = (sequence: number, entry: StintLogEntry) =>
    act(() =>
      socket.onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: "first",
          workItem: "board",
          sequence,
          entry,
        }),
      }),
    );
  const at = "2026-10-09T10:00:00Z";
  send(1, {
    type: "started",
    at,
    stint: {
      id: "first",
      workItem: "board",
      stage: "implement",
      ticket: 1,
      agent: "codex",
      worktree: { path: "/worktree", branch: "stintwork/board" },
      baseCommit: "base",
      brief: {
        skill: null,
        pointers: [],
        lastHandoff: null,
        changedPaths: [],
        prompt: "Read first",
      },
    },
  });
  send(2, { type: "event", at, event: { type: "message_delta", id: "1", text: "Hello " } });
  send(3, { type: "event", at, event: { type: "message_delta", id: "1", text: "world" } });
  send(2, { type: "event", at, event: { type: "message_delta", id: "1", text: "Stale text" } });
  expect(result.current.snapshot?.workItems[0].activeStint?.events).toEqual([
    { type: "message", id: "1", text: "Hello world", at },
  ]);
  const permission = {
    type: "permission" as const,
    toolCallId: "git",
    title: "git add",
    kind: "execute",
    automatic: true,
    decision: { outcome: "selected" as const, optionId: "reject", kind: "reject_once" },
  };
  send(4, { type: "event", at, event: permission });
  expect(result.current.snapshot?.workItems[0].activeStint?.events).toEqual([
    { type: "message", id: "1", text: "Hello world", at },
    permission,
  ]);
  expect(result.current.connection).toBe("live");
  expect(socket.close).not.toHaveBeenCalled();
  const handoff = {
    stint: "first",
    agent: "codex",
    stoppedAt: "Code",
    unresolved: "Checks",
    nextStep: "Review",
  };
  send(5, {
    type: "ended",
    at: "2026-10-09T10:01:00Z",
    status: "finished",
    checkpointCommit: "checkpoint",
    handoff,
  });
  expect(result.current.snapshot?.workItems[0].activeStint).toBeNull();
  expect(result.current.snapshot?.workItems[0].stints[0]).toMatchObject({
    id: "first",
    status: "finished",
    endedAt: "2026-10-09T10:01:00Z",
    checkpointCommit: "checkpoint",
    handoff,
  });
});

test("does not let a delayed GET overwrite a newer live snapshot", async () => {
  let resolveRequest: (value: ReturnType<typeof response>) => void = () => {};
  vi.mocked(fetch).mockReturnValue(
    new Promise<Response>((resolve) => {
      resolveRequest = resolve;
    }),
  );
  const { result } = renderHook(useProjectSnapshot);
  act(() => TestSocket.instances[0].sendSnapshot({ ...snapshot, name: "Newer project" }));
  await act(async () => {
    resolveRequest(response());
  });
  expect(result.current.snapshot?.name).toBe("Newer project");
});

test("a reconnect snapshot restores rich events and pending permissions, then merges live tool updates and decisions", async () => {
  const at = "2026-10-09T10:00:00Z";
  const rich: StintLogEvent[] = [
    {
      type: "plan",
      id: "plan",
      entries: [{ content: "Edit", priority: "high", status: "in_progress" }],
    },
    {
      type: "tool_call",
      toolCallId: "edit",
      title: "Edit file",
      kind: "edit",
      status: "in_progress",
      locations: [{ path: "/worktree/file" }],
    },
    { type: "file_edit", toolCallId: "edit", path: "/worktree/file" },
    {
      type: "permission_request",
      requestId: "request",
      toolCallId: "git",
      title: "git add",
      kind: "execute",
      automatic: false,
      options: [
        {
          optionId: "cancel",
          name: "No, and tell Codex what to do differently",
          kind: "reject_once",
        },
      ],
    },
  ];
  const active = foldStintLog([
    {
      type: "started",
      at,
      stint: {
        id: "first",
        workItem: "board",
        stage: "implement",
        ticket: 1,
        agent: "codex",
        worktree: { path: "/worktree", branch: "stintwork/board" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
      },
    },
    ...rich.map((event): StintLogEntry => ({ type: "event", at, event })),
  ]);
  if (!active) throw new Error("Expected a stint");
  const next: ProjectSnapshot = {
    ...snapshot,
    workItems: snapshot.workItems.map((item) => ({
      ...item,
      activeStint: active,
      stints: [summarizeStint(active)],
    })),
  };
  next.attentionItems = deriveAttentionItems(next);
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  const socket = TestSocket.instances[0];
  act(() => socket.sendSnapshot(next));
  expect(result.current.snapshot?.workItems[0].activeStint?.events).toEqual(active.events);
  expect(result.current.snapshot?.attentionItems).toMatchObject([
    { requestId: "request", raisedAt: at },
  ]);
  const updates: StintLogEvent[] = [
    {
      type: "tool_call_update",
      toolCallId: "edit",
      status: "completed",
      content: [{ type: "text", text: "Saved" }],
    },
    {
      type: "permission",
      requestId: "request",
      toolCallId: "git",
      title: "git add",
      kind: "execute",
      automatic: false,
      decision: { outcome: "selected", optionId: "cancel", kind: "reject_once" },
    },
  ];
  updates.forEach((event, index) => {
    act(() =>
      socket.onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: "first",
          workItem: "board",
          sequence: index + 1,
          entry: { type: "event", at, event },
        }),
      }),
    );
  });
  expect(result.current.snapshot?.workItems[0].activeStint?.events).toMatchObject([
    rich[0],
    { ...rich[1], status: "completed", content: [{ type: "text", text: "Saved" }] },
    rich[2],
    rich[3],
    updates[1],
  ]);
  expect(result.current.connection).toBe("live");
  expect(result.current.snapshot?.attentionItems).toEqual([]);
  expect(socket.close).not.toHaveBeenCalled();
});

test("reconnects after a socket failure, polls GET while offline, and stops polling when live", async () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(useProjectSnapshot);
  await act(async () => {});
  act(() => TestSocket.instances[0].sendSnapshot(snapshot));
  act(() => TestSocket.instances[0].onerror?.());
  expect(result.current.connection).toBe("reconnecting");
  expect(TestSocket.instances[0].close).toHaveBeenCalledOnce();
  expect(TestSocket.instances[0].onclose).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(TestSocket.instances).toHaveLength(2);
  vi.mocked(fetch).mockImplementation(async () =>
    response({ ...snapshot, name: "Polled project" }),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  expect(result.current.snapshot?.name).toBe("Polled project");
  act(() => TestSocket.instances[1].sendSnapshot(snapshot));
  const requests = vi.mocked(fetch).mock.calls.length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(fetch).toHaveBeenCalledTimes(requests);
  unmount();
  expect(TestSocket.instances[1].close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test("falls back when WebSocket is unavailable and retries failed GET requests", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", undefined);
  vi.mocked(fetch).mockRejectedValueOnce(new Error("Server unavailable"));
  const { result, unmount } = renderHook(useProjectSnapshot);
  await act(async () => {});
  expect(result.current.error).toBe("Server unavailable");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(result.current.snapshot).toEqual(snapshot);
  expect(result.current.error).toBeUndefined();
  expect(result.current.connection).toBe("reconnecting");
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("rejects malformed live data without discarding the last usable project", async () => {
  const { result, unmount } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  act(() => TestSocket.instances[0].onmessage?.({ data: '{"workItems":[{}]}' }));
  expect(result.current.snapshot).toEqual(snapshot);
  expect(result.current.connection).toBe("reconnecting");
  unmount();
});

test.each([
  { spec: { path: ".scratch/board/spec.md", text: 42 } },
  {
    tickets: [
      {
        number: 1,
        slug: "slice",
        title: "Slice",
        status: "open",
        body: "# Slice",
        path: ".scratch/board/issues/01-slice.md",
        resolved: false,
        blocked: false,
        blockedBy: null,
      },
    ],
  },
  {
    tickets: [
      {
        number: 1,
        slug: "slice",
        title: "Slice",
        status: "open",
        body: null,
        path: ".scratch/board/issues/01-slice.md",
        resolved: false,
        blocked: false,
        blockedBy: [],
      },
    ],
  },
])("rejects malformed drawer content without replacing the snapshot: %j", async (fields) => {
  const { result, unmount } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
  act(() =>
    TestSocket.instances[0].onmessage?.({
      data: JSON.stringify({ ...snapshot, workItems: [{ ...snapshot.workItems[0], ...fields }] }),
    }),
  );
  expect(result.current.snapshot).toEqual(snapshot);
  expect(result.current.connection).toBe("reconnecting");
  unmount();
});

test("aborts pending requests and detaches socket handlers on unmount", () => {
  vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
  const { unmount } = renderHook(useProjectSnapshot);
  const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
  unmount();
  expect(signal?.aborted).toBe(true);
  expect(TestSocket.instances[0].onmessage).toBeNull();
  expect(TestSocket.instances[0].close).toHaveBeenCalledOnce();
});

test("live request and stint-end entries update attention items immediately without a full snapshot", async () => {
  const initial = attentionSnapshot([]);
  vi.mocked(fetch).mockResolvedValue(response(initial));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(initial));
  const socket = TestSocket.instances[0];
  act(() => socket.sendSnapshot(initial));
  const pending = attentionSnapshot();
  const event = pending.workItems[0].activeStint?.events[0];
  if (!event) throw new Error("Expected a permission request.");
  function send(sequence: number, entry: StintLogEntry) {
    act(() =>
      socket.onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: "stint",
          workItem: "first",
          sequence,
          entry,
        }),
      }),
    );
  }
  send(1, { type: "event", at: "2026-10-09T10:15:00Z", event });
  expect(result.current.snapshot?.attentionItems).toEqual(pending.attentionItems);
  send(1, { type: "event", at: "2026-10-09T10:15:00Z", event });
  expect(result.current.snapshot?.attentionItems).toHaveLength(1);
  send(2, { type: "ended", at: "2026-10-09T10:16:00Z", status: "failed" });
  expect(result.current.snapshot?.attentionItems).toEqual([]);
});

test.each([
  { attentionItems: null },
  { attentionItems: [{ ...attentionSnapshot().attentionItems[0], options: null }] },
  { attentionItems: [{ ...attentionSnapshot().attentionItems[0], raisedAt: "not a date" }] },
  { agents: [{ id: "agent", displayName: "Agent", capabilities: { declineEndsTurn: "yes" } }] },
])(
  "rejects malformed attention snapshots while retaining the last usable project: %j",
  async (fields) => {
    const { result, unmount } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
    act(() =>
      TestSocket.instances[0].onmessage?.({ data: JSON.stringify({ ...snapshot, ...fields }) }),
    );
    expect(result.current.snapshot).toEqual(snapshot);
    expect(result.current.connection).toBe("reconnecting");
    unmount();
  },
);

test("times out a socket that never sends its initial snapshot", async () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(useProjectSnapshot);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8000);
  });
  expect(result.current.snapshot).toEqual(snapshot);
  expect(result.current.connection).toBe("reconnecting");
  expect(TestSocket.instances[0].close).toHaveBeenCalledOnce();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(TestSocket.instances).toHaveLength(2);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("recovery reconnect retains one history and logical permission; success alone adds no attention", async () => {
  const { recoverySnapshot, recoveryPermission } = await import("./recovery-test-fixtures");
  const next = recoverySnapshot();
  const active = next.workItems[0].activeStint;
  if (!active) throw new Error("Expected active recovery stint");
  active.events.push(recoveryPermission());
  next.attentionItems = deriveAttentionItems(next);
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() =>
    expect(result.current.snapshot?.workItems[0].activeStint?.recovery?.state).toBe("resuming"),
  );
  act(() => TestSocket.instances[0].sendSnapshot(next));
  const send = (sequence: number, entry: StintLogEntry) =>
    act(() =>
      TestSocket.instances.at(-1)?.onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId: active.id,
          workItem: active.workItem,
          sequence,
          entry,
        }),
      }),
    );
  const entry: StintLogEntry = {
    type: "event",
    at: "2026-10-26T10:04:00Z",
    event: { type: "message_delta", id: "new:message", text: "Continuation 原文" },
  };
  send(10, entry);
  send(10, entry);
  const current = result.current.snapshot;
  if (!current) throw new Error("Expected recovery snapshot");
  const saved = structuredClone(current);
  vi.mocked(fetch).mockImplementation(async () => response(saved));
  vi.useFakeTimers();
  act(() => TestSocket.instances[0].onclose?.());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  act(() => TestSocket.instances.at(-1)?.sendSnapshot(saved));
  send(10, entry);
  expect(
    result.current.snapshot?.workItems[0].activeStint?.events.filter(
      (event) => event.type === "message",
    ),
  ).toMatchObject([{ text: "Agent content 原文" }, { text: "Continuation 原文" }]);
  expect(result.current.snapshot?.attentionItems).toHaveLength(1);
  const live = recoveryPermission("live");
  send(11, { type: "event", at: live.at, event: live });
  send(12, { type: "recovery", version: 1, at: live.at, kind: "resume", state: "resumed" });
  expect(result.current.snapshot?.attentionItems).toMatchObject([
    { kind: "permission", attemptId: "current", raisedAt: "2026-10-26T10:00:02Z" },
  ]);
  expect(result.current.snapshot?.workItems[0].stints).toHaveLength(1);
  send(13, {
    type: "event",
    at: live.at,
    event: {
      type: "permission",
      requestId: live.requestId,
      attemptId: live.attemptId,
      toolCallId: live.toolCallId,
      title: live.title,
      kind: live.kind,
      automatic: false,
      decision: { outcome: "selected", optionId: "no", kind: "reject_once" },
    },
  });
  send(14, {
    type: "event",
    at: live.at,
    event: {
      type: "permission_delivery",
      requestId: live.requestId,
      attemptId: live.attemptId,
      outcome: "written",
    },
  });
  expect(result.current.snapshot?.attentionItems).toEqual([]);
  const final = result.current.snapshot;
  if (!final) throw new Error("Expected final recovery snapshot");
  act(() => TestSocket.instances.at(-1)?.sendSnapshot(final));
  expect(result.current.snapshot?.attentionItems).toEqual([]);
  expect(
    result.current.snapshot?.workItems[0].activeStint?.events.filter(
      (event) => event.type === "message",
    ),
  ).toHaveLength(2);
});

test("accepts stale approval attention over HTTP and live snapshots", async () => {
  const next = mixedAttentionSnapshot();
  next.workItems[0].stage = "tickets";
  next.workItems[0].column = "tickets";
  next.workItems[0].stages.spec = {
    approved: {
      by: "Developer",
      at: "2026-10-29T12:00:00Z",
      commit: "abc",
      state: "stale",
      stateReason: "head-changed",
    },
  };
  next.attentionItems = deriveAttentionItems(next);
  expect(next.attentionItems).toContainEqual(
    expect.objectContaining({ kind: "approval-stale", stage: "spec" }),
  );
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot(next));
  expect(result.current.snapshot).toEqual(next);
  expect(result.current.connection).toBe("live");
});

test("accepts a stale approval with an invalid timestamp over HTTP and live snapshots", async () => {
  const next = mixedAttentionSnapshot();
  next.workItems[0].stage = "tickets";
  next.workItems[0].column = "tickets";
  next.workItems[0].stages.spec = {
    approved: {
      by: "Developer",
      at: "not a date",
      commit: "abc",
      state: "stale",
      stateReason: "head-changed",
    },
  };
  next.attentionItems = deriveAttentionItems(next);
  expect(next.attentionItems).toContainEqual(
    expect.objectContaining({ kind: "approval-stale", raisedAt: "1970-01-01T00:00:00.000Z" }),
  );
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot(next));
  expect(result.current.snapshot).toEqual(next);
  expect(result.current.connection).toBe("live");
});

test("snapshot rejects malformed next-start status instead of rendering it", async () => {
  const { readSnapshot } = await import("./useProjectSnapshot");
  const damaged = structuredClone(snapshot) as ProjectSnapshot;
  damaged.workItems[0].nextStart = { state: "starting" } as never;
  expect(() => readSnapshot(damaged)).toThrow();
});

test("a peer update, reconnect and primary stint ending retain the other ticket requests", async () => {
  const { ticketStintFixture } = await import("./ticket-stint-fixture");
  const { snapshot: next, permission, question, plan, busy } = ticketStintFixture();
  vi.mocked(fetch).mockImplementation(async () => response(next));
  const { result } = renderHook(useProjectSnapshot);
  await waitFor(() => expect(result.current.snapshot).toEqual(next));
  act(() => TestSocket.instances[0].sendSnapshot(next));
  const send = (stintId: string, entry: StintLogEntry) =>
    act(() =>
      TestSocket.instances.at(-1)?.onmessage?.({
        data: JSON.stringify({
          type: "stint",
          stintId,
          workItem: "recovery",
          sequence: 20,
          entry,
        }),
      }),
    );
  const at = "2026-10-26T10:20:00Z";
  send(question.id, {
    type: "event",
    at,
    event: { type: "message_delta", id: "more", text: "Second only" },
  });
  const updated = result.current.snapshot;
  if (!updated) throw new Error("Missing project");
  const item = updated.workItems[0];
  expect(item.activeStint?.id).toEqual(busy.id);
  expect(
    item.additionalActiveStints?.find((entry) => entry.id === question.id)?.events.at(-1),
  ).toMatchObject({ text: "Second only" });
  expect(updated.attentionItems.map((entry) => entry.stintId).sort()).toEqual([
    permission.id,
    plan.id,
  ]);
  vi.mocked(fetch).mockImplementation(async () => response(updated));
  vi.useFakeTimers();
  act(() => TestSocket.instances[0].onclose?.());
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  act(() => TestSocket.instances.at(-1)?.sendSnapshot(updated));
  send(busy.id, { type: "ended", at, status: "stopped" });
  expect(result.current.connection).toBe("live");
  expect(result.current.snapshot?.workItems[0].activeStint?.id).toBe(plan.id);
  expect(
    result.current.snapshot?.workItems[0].additionalActiveStints?.map((entry) => entry.id),
  ).toEqual([question.id, permission.id]);
  expect(result.current.snapshot?.attentionItems).toEqual(updated.attentionItems);
});

test.each(["duplicate", "different work item"])(
  "rejects a snapshot with a %s stint target",
  async (kind) => {
    const { ticketStintFixture } = await import("./ticket-stint-fixture");
    const { snapshot: next, permission, busy } = ticketStintFixture();
    const { result } = renderHook(useProjectSnapshot);
    await waitFor(() => expect(result.current.snapshot).toEqual(snapshot));
    if (kind === "duplicate") permission.id = busy.id;
    else permission.workItem = "unrelated";
    act(() => TestSocket.instances[0].sendSnapshot(next));
    expect(result.current.connection).toBe("reconnecting");
    expect(result.current.snapshot).toEqual(snapshot);
  },
);

test("snapshot accepts a recovered ticket tracker", async () => {
  const { readSnapshot } = await import("./useProjectSnapshot");
  const recovered = structuredClone(snapshot) as ProjectSnapshot;
  recovered.workItems[0].sequence = { state: "paused", reason: "tracker-recovered" };
  expect(readSnapshot(recovered).workItems[0].sequence).toEqual(recovered.workItems[0].sequence);
});
