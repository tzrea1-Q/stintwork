// SPDX-License-Identifier: Apache-2.0

import { builtInWorkflows } from "@stintwork/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { LanguageProvider } from "../../i18n/language";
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
  ["en", en],
  ["zh-CN", zhCN],
] as const)("selects findings and sends a note in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  const findings = ["one", "two"].map((id) => ({
    id,
    axis: "Spec",
    severity: "major",
    path: "src/a.ts",
    line: 1,
    title: id,
    body: "Details",
  }));
  const item = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    stages: {},
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    stints: [
      { id: "review", stage: "review", status: "finished", findings: { commit: "abc", findings } },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) =>
    options?.method === "POST"
      ? response({ decisions: [] })
      : response({
          blockers: [],
          proposals: [],
          unresolved: null,
          requirements: [
            {
              id: "findings",
              ready: false,
              label: { text: "Findings" },
              action: { text: "Decide" },
            },
          ],
        }),
  );
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <CloseStageCard
        state={
          {
            ...state,
            item,
            t,
            workflows: builtInWorkflows,
            agents: [],
            showStageAction: true,
          } as unknown as DrawerState
        }
        openRequest
        onJump={() => {}}
      />
    </LanguageProvider>,
  );
  const all = await screen.findByRole("button", { name: t.review.findings.sendAll(2, "Codex") });
  expect(all).toBeEnabled();
  expect(document.querySelector("[data-request-actions] .brief-action")).toBeNull();
  await user.click(screen.getByRole("checkbox", { name: t.stints.reviewFindings }));
  expect(
    screen.getByRole("button", { name: t.review.findings.sendSelected(0, "Codex") }),
  ).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "one" }));
  await user.click(screen.getByRole("button", { name: t.review.findings.addNote }));
  expect(screen.getByRole("textbox", { name: t.review.findings.noteForCodex })).toHaveFocus();
  await user.type(screen.getByRole("textbox", { name: t.review.findings.noteForCodex }), "Note");
  await user.click(
    screen.getByRole("button", { name: t.review.findings.sendSelected(1, "Codex") }),
  );
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("findings/send-back"),
    expect.objectContaining({ body: JSON.stringify({ ids: ["one"], reason: "Note" }) }),
  );
  localStorage.removeItem("stintwork.language");
});

test.each([en, zhCN])("places the manual start in the gate action row", async (t) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({ blockers: [], proposals: [], unresolved: null, requirements: [] }),
  );
  const item = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    activeStint: null,
    stints: [],
    stages: {},
    tickets: [],
  };
  const view = render(
    <CloseStageCard
      state={
        {
          ...state,
          item,
          t,
          workflows: builtInWorkflows,
          agents: [],
          showStageAction: true,
        } as unknown as DrawerState
      }
      onJump={() => {}}
    />,
  );
  await waitFor(() =>
    expect(
      view.container.querySelector("[data-request-actions] .brief-action button"),
    ).not.toBeNull(),
  );
});

test.each([en, zhCN])("offers review of the current commit and shows a refusal", async (t) => {
  let finish!: (response: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation((_url, options) =>
    options?.method === "POST"
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(
          response({ blockers: [], proposals: [], unresolved: null, requirements: [] }),
        ),
  );
  const item = {
    ...state.item,
    stage: "review",
    activeStint: null,
    stints: [],
    reviewRound: { phase: "waiting", automatic: true, reason: "checkpoint-moved" },
  };
  render(
    <CloseStageCard
      state={{ ...state, item, t, workflows: builtInWorkflows } as unknown as DrawerState}
      onJump={() => {}}
    />,
  );
  const button = await screen.findByRole("button", {
    name: t.conversation.nextStart.reviewCurrent,
  });
  expect(screen.getByText(t.conversation.nextStart.checkpointMoved)).toBeVisible();
  await userEvent.click(button);
  expect(
    screen.getByRole("button", { name: t.conversation.nextStart.reviewingCurrent }),
  ).toBeDisabled();
  expect(fetcher).toHaveBeenCalledWith(
    "/api/work-items/first/review-current",
    expect.objectContaining({ method: "POST" }),
  );
  await act(async () => finish(response({ code: "worktree-dirty" }, 409)));
  expect(await screen.findByRole("alert")).toHaveTextContent(t.coreText["checks.commitChanges"]);
});

test.each([en, zhCN])(
  "accepts remaining review items in one click ($conversation.closeStage.reviewChanged)",
  async (t) => {
    const finding = {
      id: "f1",
      axis: "Spec",
      severity: "major",
      path: "src/a",
      line: 1,
      title: "First finding",
      body: "Details",
    };
    const item = {
      ...state.item,
      stage: "review",
      activeStint: null,
      headCommit: "abc",
      reviewDecisions: [
        {
          kind: "finding",
          id: "f2",
          status: "sent-back",
          reason: "",
          by: "Developer",
          at: "2026-01-01",
        },
      ],
      riskyPaths: [{ path: ".env", blob: "a".repeat(40) }],
      stints: [
        {
          id: "review",
          stage: "review",
          status: "finished",
          findings: {
            commit: "abc",
            findings: [finding, { ...finding, id: "f2", title: "Second" }],
          },
        },
      ],
    };
    const data = {
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "findings",
          ready: false,
          label: { text: "Open findings" },
          action: { text: "Review" },
        },
        {
          id: "risky-paths",
          ready: false,
          label: { text: "Risky paths" },
          action: { text: "Review" },
        },
      ],
    };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, options) =>
        options?.method === "POST" ? response({}) : response(data),
      );
    render(
      <CloseStageCard state={{ ...state, item, t } as unknown as DrawerState} onJump={() => {}} />,
    );
    const label = t.conversation.closeStage.approveAll(t === en ? "Ship" : "交付");
    const button = await screen.findByRole("button", { name: label });
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.getByText(t.review.findings.approvalWarning(2, 1))).toBeVisible();
    await userEvent.click(button);
    const call = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
    expect(JSON.parse(String(call?.[1]?.body)).acceptRemaining).toEqual({
      findings: ["f1", "f2"],
      riskyPaths: [{ id: ".env", blob: "a".repeat(40) }],
    });
  },
);

test("a changed review refreshes the list and requires another click", async () => {
  const finding = (id: string) => ({
    id,
    axis: "Spec",
    severity: "major",
    path: "src/a",
    line: 1,
    title: id,
    body: "Details",
  });
  const makeItem = (ids: string[]) => ({
    ...state.item,
    stage: "review",
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    riskyPaths: [],
    stints: [
      {
        id: "review",
        stage: "review",
        status: "finished",
        findings: { commit: "abc", findings: ids.map(finding) },
      },
    ],
  });
  const data = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "findings",
        ready: false,
        label: { text: "Open findings" },
        action: { text: "Review" },
      },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    if (url === "/api/project") return response({ workItems: [makeItem(["first", "second"])] });
    if (options?.method === "POST") return response({ code: "review-changed", preview: data }, 409);
    return response(data);
  });
  render(
    <CloseStageCard
      state={{ ...state, item: makeItem(["first"]) } as unknown as DrawerState}
      onJump={() => {}}
    />,
  );
  const button = await screen.findByRole("button", { name: "Approve all and enter Ship" });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  expect(await screen.findByText(en.conversation.closeStage.reviewChanged)).toBeVisible();
  expect((await screen.findAllByText("second"))[0]).toBeVisible();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});

test("bulk approval with failed checks asks for a reason and names the acceptance", async () => {
  const finding = {
    id: "f1",
    axis: "Spec",
    severity: "major",
    path: "src/a",
    line: 1,
    title: "First",
    body: "Details",
  };
  const item = {
    ...state.item,
    stage: "review",
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    riskyPaths: [],
    checkCommands: [{ name: "Test", command: "test" }],
    checks: [{ name: "Test", command: "test", commit: "abc", status: "failed" }],
    checkExecution: null,
    stints: [
      {
        id: "review",
        stage: "review",
        status: "finished",
        findings: { commit: "abc", findings: [finding] },
      },
    ],
  };
  const data = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "findings",
        ready: false,
        label: { text: "Open findings" },
        action: { text: "Review" },
      },
      { id: "checks", ready: false, label: { text: "Failed checks" }, action: { text: "Run" } },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      options?.method === "POST" ? response({}) : response(data),
    );
  render(<CloseStageCard state={{ ...state, item } as unknown as DrawerState} onJump={() => {}} />);
  const button = await screen.findByRole("button", { name: "Approve all and enter Ship" });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(en.conversation.closeStage.failedEffect(1))).toBeVisible();
  await userEvent.click(
    within(dialog).getByRole("radio", { name: en.conversation.closeStage.failedReasons[3] }),
  );
  await userEvent.type(
    within(dialog).getByLabelText(en.conversation.closeStage.failedOtherDetails),
    "Known failure",
  );
  await userEvent.click(
    within(dialog).getByRole("button", { name: en.conversation.closeStage.approveAnyway }),
  );
  const call = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
    failedChecksReason: "Known failure",
    acceptRemaining: { findings: ["f1"], riskyPaths: [] },
  });
});

test("Review shows every unmet condition before collapsed met evidence", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "review",
          ready: true,
          label: { text: "Review complete" },
          action: { text: "Start Review" },
        },
        {
          id: "findings",
          ready: false,
          label: { text: "2 findings need your decision" },
          action: { text: "Decide findings" },
        },
        {
          id: "checks",
          ready: false,
          label: { text: "Checks failed: Test" },
          action: { text: "Run checks" },
        },
      ],
    }),
  );
  render(
    <CloseStageCard
      state={
        {
          ...state,
          item: {
            ...state.item,
            stage: "review",
            activeStint: null,
            checks: [{ name: "Test", status: "failed" }],
          },
          setReviewOpen: vi.fn(),
        } as unknown as DrawerState
      }
      openRequest
      onJump={() => {}}
    />,
  );
  expect(await screen.findByText("2 findings need your decision")).toBeVisible();
  expect(screen.getByText("Checks failed: Test")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open review" })).toHaveClass("border");
  expect(screen.getByRole("button", { name: "Run the checks again" })).toBeVisible();
  expect(
    within(
      screen.getByText("2 findings need your decision").closest("li") as HTMLElement,
    ).getByRole("button", { name: "Open review" }),
  ).toBeVisible();
  expect(screen.getByText("Review complete")).not.toBeVisible();
  expect(screen.getByRole("button", { name: "Approve and move to Ship" })).toBeDisabled();
  expect(screen.getByText("Decide findings")).toBeVisible();
});

test("failed-check approval requires a reason and sends it with close-stage", async () => {
  const requirements = [
    {
      id: "review",
      ready: true,
      label: { text: "Review complete" },
      action: { text: "Start Review" },
    },
    {
      id: "checks",
      ready: false,
      label: { text: "Checks failed: Test" },
      action: { text: "Run checks" },
    },
  ];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      options?.method === "POST"
        ? response({ stage: "ship" })
        : response({ blockers: [], proposals: [], unresolved: null, requirements }),
    );
  render(
    <CloseStageCard
      state={
        {
          ...state,
          item: {
            ...state.item,
            stage: "review",
            activeStint: null,
            checkCommands: [{ name: "Test", command: "test" }],
            checks: [{ name: "Test", command: "test", commit: "abc1234", status: "failed" }],
            checkExecution: null,
          },
        } as unknown as DrawerState
      }
      onJump={() => {}}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Approve with failed checks…" }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByRole("heading", { name: en.conversation.closeStage.failedTitle }),
  ).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Approve with failed checks…" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Approve with failed checks…" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Approve with failed checks…" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Approve with failed checks…" }));
  const reopened = screen.getByRole("dialog");
  const confirm = within(reopened).getByRole("button", {
    name: en.conversation.closeStage.approveAnyway,
  });
  expect(confirm).toBeDisabled();
  expect(within(reopened).getByText("Test")).toBeVisible();
  await user.click(
    within(reopened).getByRole("radio", { name: en.conversation.closeStage.failedReasons[3] }),
  );
  const reason = within(reopened).getByRole("textbox", {
    name: en.conversation.closeStage.failedOtherDetails,
  });
  await user.type(reason, "Known failure");
  await user.click(confirm);
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, options]) =>
          String(url).endsWith("/close-stage") &&
          options?.method === "POST" &&
          JSON.parse(String(options.body)).failedChecksReason === "Known failure",
      ),
    ).toBe(true),
  );
});

test.each(["findings", "freshness", "memory", "risky-paths"])(
  "failed-check approval is unavailable with unmet %s",
  async (condition) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      response({
        blockers: [],
        proposals: [],
        unresolved: null,
        requirements: [
          {
            id: "checks",
            ready: false,
            label: { text: "Checks failed: Test" },
            action: { text: "Run checks" },
          },
          {
            id: condition,
            ready: false,
            label: { text: `Blocked ${condition}` },
            action: { text: "Review" },
          },
        ],
      }),
    );
    render(
      <CloseStageCard
        state={
          {
            ...state,
            item: {
              ...state.item,
              stage: "review",
              activeStint: null,
              checkCommands: [{ name: "Test", command: "test" }],
              checks: [{ name: "Test", command: "test", commit: "abc1234", status: "failed" }],
              checkExecution: null,
            },
            setReviewOpen: vi.fn(),
          } as unknown as DrawerState
        }
        onJump={() => {}}
      />,
    );
    expect(await screen.findByText(new RegExp(`Blocked ${condition}`))).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Approve with failed checks…" }),
    ).not.toBeInTheDocument();
  },
);

test("decides and sends back individual findings from the Review gate card", async () => {
  const checks = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "findings",
        ready: false,
        label: { text: "2 findings need your decision" },
        action: { text: "Decide findings" },
      },
    ],
  };
  const finding = (id: string) => ({
    id,
    axis: "Spec",
    severity: id === "first" ? "major" : "nit",
    path: "src/a.ts",
    line: 1,
    title: id,
    body: "Details",
  });
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    if (options?.method !== "POST") return response(checks);
    if (String(url).endsWith("/findings/decision"))
      return response({
        decision: { kind: "finding", id: "first", status: "accepted", reason: "Known" },
      });
    return response({ decisions: [{ kind: "finding", id: "second", status: "sent-back" }] });
  });
  const item = {
    ...state.item,
    stage: "review",
    activeStint: null,
    slug: "first",
    headCommit: "abc",
    stages: { implement: { agent: "claude" } },
    reviewDecisions: [],
    stints: [
      {
        id: "review",
        stage: "review",
        status: "finished",
        findings: { commit: "abc", findings: [finding("first"), finding("second")] },
      },
    ],
  };
  render(
    <CloseStageCard
      state={{ ...state, item } as unknown as DrawerState}
      openRequest
      onJump={() => {}}
    />,
  );
  const user = userEvent.setup();
  const first = (await screen.findByRole("checkbox", { name: "first" })).closest(
    "article",
  ) as HTMLElement;
  const primary = screen.getByRole("button", { name: "Send all 2 back to Claude" });
  expect(primary).toBeEnabled();
  const card = first.closest("[data-gate-card]") as HTMLElement;
  const scroll = first.closest(".overflow-y-auto") as HTMLElement;
  expect(scroll).toHaveClass("min-h-0", "flex-1", "overscroll-contain");
  expect(card.querySelectorAll(".overflow-y-auto")).toHaveLength(1);
  expect(scroll).not.toContainElement(primary);
  expect(within(first).getByText("src/a.ts:1")).toBeVisible();
  expect(within(first).getByText("major")).toBeVisible();
  expect(within(first).queryByText("Details")).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "second" }));
  await user.click(screen.getByRole("button", { name: "Accept selected…" }));
  const acceptance = screen.getByRole("dialog");
  await user.type(within(acceptance).getByRole("textbox"), "Known");
  await user.click(within(acceptance).getByRole("button", { name: "Save acceptance" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, options]) =>
          String(url).endsWith("/findings/decision") &&
          JSON.stringify(JSON.parse(String(options?.body)).ids) === JSON.stringify(["first"]),
      ),
    ).toBe(true),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const second = screen.getByRole("checkbox", { name: "second" }).closest("article") as HTMLElement;
  expect(within(second).getByText("nit")).toHaveClass("bg-stopped-soft");
  await user.click(screen.getByRole("checkbox", { name: "second" }));
  await user.click(screen.getByRole("button", { name: "Add a note" }));
  await user.type(
    screen.getByRole("textbox", { name: "Note for Codex" }),
    "Please preserve compatibility",
  );
  await user.click(screen.getByRole("button", { name: /Send 1 back/ }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, options]) =>
          String(url).endsWith("/findings/send-back") &&
          JSON.stringify(JSON.parse(String(options?.body)).ids) === JSON.stringify(["second"]) &&
          JSON.parse(String(options?.body)).reason === "Please preserve compatibility",
      ),
    ).toBe(true),
  );
});

test("collapsed Review shows the checks blocker and runs checks before approval", async () => {
  let ready = false;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    if (options?.method === "POST" && String(_url).endsWith("/checks")) {
      ready = true;
      return response({ execution: {} }, 202);
    }
    if (options?.method === "POST") return response({ stage: "ship" });
    return response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "checks",
          ready,
          label: { text: "Every configured check passing" },
          action: { text: "Run checks" },
        },
      ],
    });
  });
  render(
    <CloseStageCard
      state={
        {
          ...state,
          item: { ...state.item, stage: "review", activeStint: null, checks: [] },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  const approve = screen.getByRole("button", { name: "Approve and move to Ship" });
  expect(approve).toBeDisabled();
  expect(await screen.findByText(en.conversation.closeStage.checksMissing)).toBeVisible();
  const run = screen.getByRole("button", { name: "Run checks" });
  run.focus();
  await userEvent.setup().keyboard("{Enter}");
  await waitFor(() => expect(approve).toBeEnabled());
  await userEvent.setup().click(approve);
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      "/api/work-items/first/close-stage",
      expect.objectContaining({ method: "POST" }),
    ),
  );
});

test.each(["findings", "freshness"])(
  "collapsed Review exposes the %s blocker and review action",
  async (id) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      response({
        blockers: [],
        proposals: [],
        unresolved: null,
        requirements: [
          { id, ready: false, label: { text: `Blocked ${id}` }, action: { text: `Resolve ${id}` } },
        ],
      }),
    );
    const open = vi.fn();
    render(
      <CloseStageCard
        state={
          {
            ...state,
            item: { ...state.item, stage: "review", activeStint: null },
            setReviewOpen: open,
          } as unknown as DrawerState
        }
        onJump={() => {}}
      />,
    );
    expect(await screen.findByText(new RegExp(`Blocked ${id}`))).toBeVisible();
    expect(screen.getByRole("button", { name: "Approve and move to Ship" })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Open review" }));
    expect(open).toHaveBeenCalledWith(true);
  },
);

test("Review evidence rows show reasons and open the existing review", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "findings",
          ready: false,
          label: { text: "Every finding resolved or accepted", code: "gate.findingsDecided" },
          action: { text: "Resolve or accept each current finding.", code: "gate.decideFindings" },
        },
        {
          id: "checks",
          ready: true,
          label: { text: "Every configured check passing", code: "gate.checksPassing" },
          action: { text: "Run checks", code: "gate.runChecks" },
        },
      ],
    }),
  );
  const openReview = vi.fn();
  const targetReview = vi.fn();
  const item = { ...state.item, stage: "review" };
  render(
    <CloseStageCard
      state={
        { ...state, item, setReviewOpen: openReview, setReviewTarget: targetReview } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(await screen.findByText("Every finding resolved or accepted")).toBeVisible();
  expect(screen.getByText("Resolve or accept each current finding.")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Open review" }));
  expect(openReview).toHaveBeenCalledWith(true);
  expect(targetReview).toHaveBeenCalledWith("findings");
});

test("Review memory rejection warns about fresh evidence", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      unresolved: null,
      proposals: [
        {
          path: "GLOSSARY.md",
          kind: "modified",
          before: "Old",
          after: "New",
          hash: "a".repeat(64),
        },
      ],
      requirements: [],
    }),
  );
  render(
    <CloseStageCard
      state={{ ...state, item: { ...state.item, stage: "review" } } as DrawerState}
      onJump={() => {}}
    />,
  );
  await userEvent.setup().click(await screen.findByRole("checkbox", { name: "GLOSSARY.md" }));
  expect(screen.getByText(en.conversation.closeStage.reviewStaleAfterReject)).toBeVisible();
});

test("Review memory action focuses the proposal decision", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      unresolved: null,
      requirements: [
        {
          id: "memory",
          ready: false,
          label: { text: "Memory" },
          action: { text: "Decide memory" },
        },
      ],
    }),
  );
  render(
    <CloseStageCard
      state={{ ...state, item: { ...state.item, stage: "review" } } as DrawerState}
      onJump={() => {}}
    />,
  );
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: en.conversation.closeStage.proposals }));
  expect(screen.getByRole("checkbox", { name: "GLOSSARY.md" })).toHaveFocus();
});

test("collapsed Review offers the memory proposal action", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      unresolved: null,
      requirements: [
        {
          id: "memory",
          ready: false,
          label: { text: "1 memory proposal needs your decision" },
          action: { text: "Decide memory" },
        },
      ],
    }),
  );
  render(
    <CloseStageCard
      state={
        { ...state, item: { ...state.item, stage: "review", activeStint: null } } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: en.conversation.closeStage.proposals }));
  expect(await screen.findByRole("checkbox", { name: "GLOSSARY.md" })).toBeVisible();
});

test("Review warns when rejecting a mode-only memory change", async () => {
  const entry = {
    path: "GLOSSARY.md",
    kind: "modified",
    before: "Same",
    after: "Same",
    hash: "a".repeat(64),
  };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [entry],
      groups: [{ ...entry, proposals: [entry], rejectionChangesContent: true }],
      unresolved: null,
      requirements: [],
    }),
  );
  render(
    <CloseStageCard
      state={{ ...state, item: { ...state.item, stage: "review" } } as DrawerState}
      onJump={() => {}}
    />,
  );
  await userEvent.setup().click(await screen.findByRole("checkbox", { name: "GLOSSARY.md" }));
  expect(screen.getByText(en.conversation.closeStage.reviewStaleAfterReject)).toBeVisible();
});

test("Review checks can be run from the evidence row", async () => {
  const ready = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "checks",
        ready: false,
        label: { text: "Every configured check passing", code: "gate.checksPassing" },
        action: { text: "Run all configured checks", code: "gate.runChecks" },
      },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(ready))
    .mockResolvedValueOnce(response({ execution: {} }, 202))
    .mockResolvedValueOnce(response(ready));
  render(
    <CloseStageCard
      state={
        { ...state, item: { ...state.item, stage: "review", activeStint: null } } as DrawerState
      }
      openRequest
      onJump={() => {}}
    />,
  );
  await userEvent.setup().click(await screen.findByRole("button", { name: "Run checks" }));
  expect(screen.queryByText("Run all configured checks")).not.toBeInTheDocument();
  expect(
    fetcher.mock.calls.some(
      ([url, options]) =>
        String(url) === "/api/work-items/first/checks" && options?.method === "POST",
    ),
  ).toBe(true);
});

test("interrupted checks explain recovery and can be run again", async () => {
  const preview = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "checks",
        ready: false,
        label: { text: "Every configured check passing", code: "gate.checksPassing" },
        action: { text: "Run checks", code: "gate.runChecks" },
      },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(preview))
    .mockResolvedValueOnce(response({ execution: {} }, 202))
    .mockResolvedValueOnce(response(preview));
  render(
    <CloseStageCard
      state={
        {
          ...state,
          item: {
            ...state.item,
            stage: "review",
            activeStint: null,
            checks: [
              {
                name: "Tests",
                command: "test",
                status: "cancelled",
                commit: "abc",
                durationMs: 1,
                outputExcerpt: "Checks interrupted by a project server restart.",
              },
            ],
          },
        } as DrawerState
      }
      openRequest
      onJump={() => {}}
    />,
  );
  expect(
    await screen.findByText("Checks were cancelled or interrupted. Run checks again."),
  ).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Run the checks again" }));
  expect(fetcher).toHaveBeenCalledWith("/api/work-items/first/checks", { method: "POST" });
});

test("Review approval refusal names the failed condition and its reason", async () => {
  const ready = { blockers: [], proposals: [], unresolved: null, requirements: [] };
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: [{ id: "approval", status: "failed", error: "approval-failed" }],
  };
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(ready))
    .mockResolvedValueOnce(
      response(
        {
          code: "approval-failed",
          progress,
          reason: "Evidence changed while approving.",
          conditions: [
            { id: "checks", ready: false, label: "Check condition", action: "Check reason" },
          ],
        },
        409,
      ),
    )
    .mockResolvedValue(response(ready));
  render(
    <CloseStageCard
      state={
        { ...state, item: { ...state.item, stage: "review", activeStint: null } } as DrawerState
      }
      openRequest
      onJump={() => {}}
    />,
  );
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Approve and move to Ship" }));
  expect(await screen.findByText(/Check condition/)).toHaveTextContent("Check reason");
  expect(screen.getByText(/Evidence changed while approving/)).toBeVisible();
});

test("Review evidence actions support keyboard checks and target risky paths", async () => {
  const data = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      { id: "checks", ready: false, label: { text: "Checks" }, action: { text: "Run checks" } },
      {
        id: "risky-paths",
        ready: false,
        label: { text: "Risky paths" },
        action: { text: "Handle risks" },
      },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(response(data));
  const target = vi.fn();
  const open = vi.fn();
  render(
    <CloseStageCard
      state={
        {
          ...state,
          item: { ...state.item, stage: "review", activeStint: null },
          setReviewTarget: target,
          setReviewOpen: open,
        } as DrawerState
      }
      openRequest
      onJump={() => {}}
    />,
  );
  const user = userEvent.setup();
  const checks = await screen.findByRole("button", { name: "Run checks" });
  checks.focus();
  await user.keyboard("{Enter}");
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith("/api/work-items/first/checks", { method: "POST" }),
  );
  const review = screen.getByRole("button", { name: "Open review" });
  review.focus();
  await user.keyboard("{Enter}");
  expect(target).toHaveBeenCalledWith("risky-paths");
  expect(open).toHaveBeenCalledWith(true);
});

test("Review evidence explains missing and failing checks", async () => {
  const ready = {
    blockers: [],
    proposals: [],
    unresolved: null,
    requirements: [
      {
        id: "checks",
        ready: false,
        label: { text: "Every configured check passing", code: "gate.checksPassing" },
        action: { text: "Run all configured checks", code: "gate.runChecks" },
      },
    ],
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => response(ready));
  const item = { ...state.item, stage: "review", activeStint: null, checks: [] };
  const view = render(
    <CloseStageCard state={{ ...state, item } as DrawerState} openRequest onJump={() => {}} />,
  );
  expect(await screen.findByText("Checks have not run.")).toBeVisible();
  view.rerender(
    <CloseStageCard
      state={{ ...state, item: { ...item, checks: [{ status: "failed" }] } } as DrawerState}
      openRequest
      onJump={() => {}}
    />,
  );
  expect(await screen.findByText("A check failed.")).toBeVisible();
});

test.each([en, zhCN])(
  "a passing check on an old commit still needs a rerun ($conversation.closeStage.staleChecks)",
  async (t) => {
    const command = { name: "Test", command: "test" };
    const item = {
      ...state.item,
      stage: "review",
      activeStint: null,
      headCommit: "current",
      checkCommands: [command],
      checks: [{ ...command, status: "passed", commit: "old" }],
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      response({
        blockers: [],
        proposals: [],
        unresolved: null,
        requirements: [
          { id: "freshness", ready: false, label: { text: "Stale" }, action: { text: "Refresh" } },
        ],
      }),
    );
    render(
      <CloseStageCard
        state={{ ...state, item, t } as unknown as DrawerState}
        openRequest
        onJump={() => {}}
      />,
    );
    expect(await screen.findByText(t.conversation.closeStage.staleChecks)).toBeVisible();
    expect(screen.getByRole("button", { name: t.review.checks.run })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: t.conversation.closeStage.approveFailed }),
    ).toBeNull();
    expect(screen.queryByText(t.conversation.closeStage.staleReview)).toBeNull();
  },
);

test("groups memory and confirms unresolved items by ticket", async () => {
  const groups = [
    {
      path: "GLOSSARY.md",
      before: "Old",
      after: "Both",
      hash: "b".repeat(64),
      proposals: [
        {
          path: "GLOSSARY.md",
          kind: "modified",
          before: "Old",
          after: "First",
          stintId: "s1",
          hash: "a".repeat(64),
          diff: "first",
        },
        {
          path: "GLOSSARY.md",
          kind: "modified",
          before: "First",
          after: "Both",
          stintId: "s2",
          hash: "b".repeat(64),
          diff: "second",
        },
      ],
    },
  ];
  const unresolvedItems = [
    { stintId: "s1", unresolved: "First question" },
    { stintId: "s2", unresolved: "Second question" },
  ];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({
        blockers: [],
        proposals: groups[0].proposals,
        groups,
        unresolved: null,
        unresolvedItems,
      }),
    )
    .mockResolvedValueOnce(response({ stage: "review" }));
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "s1", ticket: 1 },
      { id: "s2", ticket: 2 },
    ],
  };
  render(<CloseStageCard state={{ ...state, item } as DrawerState} onJump={() => {}} />);
  const user = userEvent.setup();
  expect(await screen.findByText("2 stints changed this file")).toBeVisible();
  expect(screen.getByText("First question")).toBeVisible();
  expect(screen.getByText("Second question")).toBeVisible();
  const unresolvedLabel = screen.getByText("Ticket 01");
  expect(unresolvedLabel.tagName).toBe("SPAN");
  expect(unresolvedLabel.parentElement).toHaveClass("space-y-2");
  expect(unresolvedLabel.parentElement).toContainElement(screen.getByText("First question"));
  const checkbox = screen.getByRole("checkbox", { name: "GLOSSARY.md" });
  const file = screen.getByRole("button", { name: /GLOSSARY.md/ });
  expect(within(file).getByText("2 stints changed this file")).toHaveAttribute(
    "title",
    "2 stints changed this file",
  );
  expect(within(file).getByText("2 stints changed this file")).toHaveAttribute("data-truncate");
  expect(file.parentElement?.parentElement?.parentElement).toBe(checkbox.parentElement);
  expect(screen.queryByText("Rejecting removes every grouped change to this file.")).toBeNull();
  await user.click(checkbox);
  expect(screen.getByText("Rejecting removes every grouped change to this file.")).toBeVisible();
  await user.click(file);
  const nested = screen.getByRole("button", { name: /Ticket 02/ });
  expect(nested).toHaveAttribute("aria-expanded", "false");
  nested.focus();
  await user.keyboard("{Enter}");
  expect(nested).toHaveAttribute("aria-expanded", "true");
  const nestedDiff = nested.parentElement?.querySelector("[data-diff-path='GLOSSARY.md']");
  expect(nestedDiff).toHaveTextContent("First");
  expect(nestedDiff).toHaveTextContent("Both");
  expect(nestedDiff?.querySelector(".review-hunk")).toHaveClass("overflow-x-auto");
  expect(screen.queryByText("second", { exact: true })).toBeNull();
  await user.click(checkbox);
  expect(screen.queryByText("Rejecting removes every grouped change to this file.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Confirm and approve" }));
  expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
    previewHashes: { "GLOSSARY.md": "b".repeat(64) },
    confirmedUnresolvedItems: unresolvedItems,
    unresolvedConfirmed: true,
  });
});

test("a changed stint set refreshes the banner and asks again", async () => {
  const next = { ...preview, unresolved: "A new question", blockers: [], canClose: true };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(preview))
    .mockResolvedValueOnce(response({ code: "stints-changed", preview: next }, 409))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const user = userEvent.setup();
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "Confirm and approve" }));
  expect(await screen.findByText("A new question")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Confirm and approve" }));
  expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body)).confirmedUnresolved).toBe(
    "A new question",
  );
});

test("a memory conflict names the file and explains how to retry", async () => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "done" },
      { id: "checkpoint", status: "done" },
      { id: "memory", status: "failed", error: "memory-file-conflict" },
      { id: "approval", status: "pending" },
    ],
  };
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, unresolved: null }))
    .mockResolvedValueOnce(
      response({ code: "memory-file-conflict", path: "GLOSSARY.md", progress }, 409),
    )
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, progress }));
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Approve and move to Spec" }));
  expect(await screen.findByText("Reconcile GLOSSARY.md by hand, then retry.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("a restored memory conflict still names the file", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      unresolved: null,
      progress: {
        decisions: {},
        unresolvedConfirmed: false,
        errorPath: "GLOSSARY.md",
        steps: [{ id: "memory", status: "failed", error: "memory-file-conflict" }],
      },
    }),
  );
  render(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByText("Reconcile GLOSSARY.md by hand, then retry.")).toBeVisible();
});

test("Chinese ticket approval names the stage and each unresolved stint", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      unresolvedItems: [
        { stintId: "s1", unresolved: "问题一" },
        { stintId: "s2", unresolved: "问题二" },
      ],
    }),
  );
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "s1", stage: "implement", ticket: 1 },
      { id: "s2", stage: "implement", ticket: 2 },
    ],
  };
  render(<CloseStageCard state={{ ...state, item, t: zhCN } as DrawerState} onJump={() => {}} />);
  expect(await screen.findByText("实施已完成，等待你批准")).toBeVisible();
  expect(screen.getByText("工单 01")).toBeVisible();
  expect(screen.getByText("工单 02")).toBeVisible();
  expect(screen.getByRole("button", { name: "已阅读，继续批准" })).toBeVisible();
});

test("one unresolved item among multiple stints retains its ticket attribution", async () => {
  const unresolvedItems = [{ stintId: "s2", unresolved: "Only question" }];
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({ blockers: [], proposals: [], unresolved: "Only question", unresolvedItems }),
    )
    .mockResolvedValueOnce(response({ stage: "review" }));
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "s1", stage: "implement", ticket: 1, status: "finished" },
      { id: "s2", stage: "implement", ticket: 2, status: "finished" },
    ],
  };
  render(<CloseStageCard state={{ ...state, item } as DrawerState} onJump={() => {}} />);
  expect(await screen.findByText("Ticket 02")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Confirm and approve" }));
  expect(
    JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body)).confirmedUnresolvedItems,
  ).toEqual(unresolvedItems);
});

test("a file changed by one of several stints identifies its ticket", async () => {
  const entry = {
    path: "AGENTS.md",
    kind: "modified",
    hash: "a".repeat(64),
    before: "Old",
    after: "New",
    stintId: "s2",
    diff: "-Old\n+New",
  };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [entry],
      groups: [{ ...entry, proposals: [entry] }],
      unresolved: null,
    }),
  );
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "s1", stage: "implement", ticket: 1 },
      { id: "s2", stage: "implement", ticket: 2 },
    ],
  };
  render(<CloseStageCard state={{ ...state, item } as DrawerState} onJump={() => {}} />);
  await userEvent.setup().click(await screen.findByRole("button", { name: /AGENTS.md/ }));
  expect(screen.getByText("Ticket 02")).toBeVisible();
});

test("restored multi-stint progress asks to confirm the currently shown unresolved items", async () => {
  const unresolvedItems = [
    { stintId: "s1", unresolved: "Changed question" },
    { stintId: "s2", unresolved: "Other question" },
  ];
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      unresolvedItems,
      progress: { decisions: {}, unresolvedConfirmed: true, steps: [] },
    }),
  );
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "s1", stage: "implement", ticket: 1 },
      { id: "s2", stage: "implement", ticket: 2 },
    ],
  };
  render(<CloseStageCard state={{ ...state, item } as DrawerState} onJump={() => {}} />);
  expect(await screen.findByRole("button", { name: "Confirm and approve" })).toBeVisible();
});

test("changed group hash requires review of the refreshed group", async () => {
  const entry = {
    path: "GLOSSARY.md",
    kind: "modified",
    before: "Old",
    after: "New",
    hash: "a".repeat(64),
    stintId: "s1",
  };
  const first = {
    blockers: [],
    unresolved: null,
    proposals: [entry],
    groups: [{ ...entry, proposals: [entry, { ...entry, stintId: "s2" }] }],
  };
  const next = { ...first, groups: [{ ...first.groups[0], hash: "b".repeat(64) }] };
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(first))
    .mockResolvedValueOnce(
      response({ code: "proposals-changed", proposals: first.proposals, groups: next.groups }, 409),
    )
    .mockResolvedValueOnce(response(next));
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Approve and move to Spec" }));
  expect(await screen.findByText(en.conversation.closeStage.changed)).toBeVisible();
  expect(screen.getByText(en.conversation.closeStage.newProposal)).toBeVisible();
});

test("loads the first preview under StrictMode", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation((_url, options) => {
    if (options?.signal)
      return new Promise<Response>((resolve, reject) => {
        options.signal?.addEventListener("abort", () => reject(new Error("aborted")), {
          once: true,
        });
        queueMicrotask(() => {
          if (!options.signal?.aborted) resolve(response({ ...preview, unresolved: null }));
        });
      });
    return Promise.resolve(response(preview));
  });
  render(
    <StrictMode>
      <CloseStageCard state={state} onJump={() => {}} />
    </StrictMode>,
  );
  expect(await screen.findByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("polls approval progress without letting a late poll overwrite the close result", async () => {
  const progress = (handoff: "pending" | "done", checkpoint: "pending" | "failed" = "pending") => ({
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: handoff },
      {
        id: "checkpoint",
        status: checkpoint,
        ...(checkpoint === "failed" ? { error: "no-checkpoint" } : {}),
      },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  });
  let finish!: (result: Response) => void;
  let latePoll!: (result: Response) => void;
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({ ...preview, unresolved: null, progress: progress("pending") }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, progress: progress("done") }))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          latePoll = resolve;
        }),
    )
    .mockResolvedValue(response({ ...preview, unresolved: null, progress: progress("done") }));
  render(<CloseStageCard state={state} onJump={() => {}} />);
  await screen.findByRole("button", { name: "Approve and move to Spec" });
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("button", { name: "Approve and move to Spec" }));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByText("Handoff").closest("li")).toHaveTextContent("Handoff Done");
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(fetcher).toHaveBeenCalledTimes(4);
    await act(async () =>
      finish(response({ code: "no-checkpoint", progress: progress("done", "failed") }, 409)),
    );
    expect(screen.getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
    await act(async () =>
      latePoll(response({ ...preview, unresolved: null, progress: progress("pending") })),
    );
    expect(screen.getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

test("retries a snapshot reload aborted by an in-flight close", async () => {
  let finish!: (result: Response) => void;
  let aborted = false;
  const ready = { ...preview, unresolved: null, blockers: [] };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(ready))
    .mockImplementationOnce(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(new Error("aborted"));
            },
            { once: true },
          );
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(response(ready));
  const initial = {
    ...state,
    item: {
      ...state.item,
      activeStint: { ...state.item.activeStint, id: "a", status: "running", events: [] },
    },
  } as DrawerState;
  const view = render(<CloseStageCard state={initial} onJump={() => {}} />);
  await screen.findByRole("button", { name: "Approve and move to Spec" });
  view.rerender(
    <CloseStageCard
      state={{ ...initial, item: { ...initial.item, activeStint: null } } as DrawerState}
      onJump={() => {}}
    />,
  );
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Approve and move to Spec" }));
  expect(aborted).toBe(true);
  await act(async () => finish(response({ code: "close-failed" }, 409)));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5));
});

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
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: {
            ...state.item,
            hasCloseStageProgress: true,
            activeStint: { ...state.item.activeStint, finishing: false },
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  const card = await screen.findByRole("region", { name: title });
  expect(within(card).getByRole("alert")).toHaveTextContent(
    t.conversation.closeStage.cleanupBlocked,
  );
  expect(within(card).getByRole("alert")).toHaveTextContent("PID 123 (tool)");
  await user.click(within(card).getByRole("button", { name: t.conversation.closeStage.retry }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("region", { name: title })).toBeNull();
});

test.each([en, zhCN])("startup cleanup exposes its reason before retry", async (t) => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "failed", error: "finish-in-progress" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({
        ...preview,
        unresolved: null,
        blockers: ["gate-requirements-unmet"],
        requirements: [
          {
            id: "spec",
            ready: false,
            label: { text: "Missing spec" },
            action: { text: "Write spec" },
          },
        ],
        recoveryCleanupReason: "PID 123",
        progress,
      }),
    )
    .mockResolvedValueOnce(response({ status: "recovering" }, 202))
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, blockers: [] }));
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: {
            ...state.item,
            hasCloseStageProgress: true,
            activeStint: { ...state.item.activeStint, id: "stint-1", finishing: false },
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    t.conversation.closeStage.recoveryCleanupBlocked,
  );
  expect(screen.getByText("PID 123")).not.toBeVisible();
  await userEvent.setup().click(screen.getByText(t.conversation.closeStage.recoveryDetails));
  expect(screen.getByText("PID 123")).toBeVisible();
  expect(document.querySelector("[data-close-progress]")).toBeNull();
  expect(screen.queryByText(t.conversation.closeStage.handoffFailed)).toBeNull();
  expect(screen.queryByText(t.conversation.closeStage.summary)).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: t.conversation.closeStage.retryRecovery }));
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[1][0]).toBe("/api/stints/stint-1/recovery/retry");
  expect(
    fetcher.mock.calls.filter(
      ([url, options]) => String(url).includes("close-stage") && options?.method === "POST",
    ),
  ).toHaveLength(0);
});

test.each([en, zhCN])("saved close progress still requires a separate approval", async (t) => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({ id, status: "pending" })),
  };
  const ready = { ...preview, unresolved: null, progress };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...ready, recoveryCleanupReason: "Inspection failed" }))
    .mockResolvedValueOnce(response({ status: "recovering" }, 202))
    .mockResolvedValueOnce(response(ready))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: {
            ...state.item,
            hasCloseStageProgress: true,
            activeStint: { ...state.item.activeStint, id: "stint-1", finishing: false },
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  await screen.findByText(t.conversation.closeStage.recoveryCleanupBlocked);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: t.conversation.closeStage.retryRecovery }));
  expect(fetcher.mock.calls[1][0]).toBe("/api/stints/stint-1/recovery/retry");
  expect(fetcher).toHaveBeenCalledTimes(3);
  await user.click(
    screen.getByRole("button", {
      name: t.conversation.closeStage.title(t === en ? "Spec" : "规格"),
    }),
  );
  expect(fetcher.mock.calls[3][0]).toBe("/api/work-items/first/close-stage");
});

test.each(
  [en, zhCN].flatMap((t) => ["unavailable", "cleanup-blocked"].map((code) => ({ t, code }))),
)("reports a recovery retry failure in its own words: $code", async ({ t, code }) => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, recoveryCleanupReason: "Inspection failed" }))
    .mockResolvedValueOnce(response({ code }, 409))
    .mockResolvedValueOnce(response({ ...preview, recoveryCleanupReason: "Inspection failed" }));
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: { ...state.item, activeStint: { ...state.item.activeStint, id: "s" } },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  await screen.findByText(t.conversation.closeStage.recoveryCleanupBlocked);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: t.conversation.closeStage.retryRecovery }));
  expect(await screen.findByText(t.conversation.closeStage.recoveryFailed)).toBeVisible();
  expect(screen.queryByText(t.conversation.closeStage.failedClose)).toBeNull();
});

test("refreshes on lifecycle changes, ignores streaming text, and keeps decisions", async () => {
  const progress = {
    decisions: {},
    unresolvedConfirmed: false,
    steps: [
      { id: "handoff", status: "failed", error: "finish-in-progress" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({
        ...preview,
        unresolved: null,
        progress,
        blockers: ["agent-working"],
        canClose: false,
      }),
    )
    .mockResolvedValueOnce(
      response({ ...preview, unresolved: null, progress, blockers: [], canClose: true }),
    );
  const initial = {
    ...state,
    item: {
      ...state.item,
      hasCloseStageProgress: true,
      activeStint: { ...state.item.activeStint, id: "a", status: "running", events: [] },
      stints: [],
    },
  } as DrawerState;
  const view = render(<CloseStageCard state={initial} onJump={() => {}} />);
  const user = userEvent.setup();
  const choice = await screen.findByRole("checkbox", { name: /GLOSSARY/ });
  await user.click(choice);
  expect(screen.getByRole("button", { name: en.conversation.closeStage.retry })).toBeDisabled();
  view.rerender(
    <CloseStageCard
      state={
        {
          ...initial,
          item: {
            ...initial.item,
            activeStint: {
              ...initial.item.activeStint,
              events: [{ type: "message", id: "stream", text: "new token" }],
            },
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.rerender(
    <CloseStageCard
      state={
        {
          ...initial,
          item: {
            ...initial.item,
            activeStint: null,
            stints: [{ id: "a", stage: "clarify", status: "finished", checkpointCommit: "abc" }],
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(await screen.findByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
  expect(screen.queryByText(en.conversation.closeStage.handoffFailed)).toBeNull();
  expect(screen.getByRole("checkbox", { name: /GLOSSARY/ })).not.toBeChecked();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("ignores an older preview that arrives after a newer snapshot", async () => {
  let resolveOld!: (response: Response) => void;
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveOld = resolve;
        }),
    )
    .mockResolvedValueOnce(
      response({ ...preview, unresolved: null, blockers: [], canClose: true }),
    );
  const initial = {
    ...state,
    item: {
      ...state.item,
      hasCloseStageProgress: true,
      activeStint: { ...state.item.activeStint, id: "a", status: "running", events: [] },
      stints: [],
    },
  } as DrawerState;
  const view = render(<CloseStageCard state={initial} onJump={() => {}} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.rerender(
    <CloseStageCard
      state={{ ...initial, item: { ...initial.item, activeStint: null } } as DrawerState}
      onJump={() => {}}
    />,
  );
  expect(await screen.findByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
  await act(async () =>
    resolveOld(
      response({ ...preview, unresolved: null, blockers: ["agent-working"], canClose: false }),
    ),
  );
  expect(screen.getByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
});

test("keeps confirmation across refreshes and defers refresh while closing", async () => {
  let finish!: (response: Response) => void;
  const progress = {
    decisions: {},
    unresolvedConfirmed: true,
    steps: [
      { id: "handoff", status: "pending" },
      { id: "checkpoint", status: "pending" },
      { id: "memory", status: "pending" },
      { id: "approval", status: "pending" },
    ],
  };
  const ready = { ...preview, canClose: true, progress };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(ready))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    )
    .mockImplementation(async () =>
      response({ ...ready, progress: { ...progress, unresolvedConfirmed: false } }),
    );
  const initial = {
    ...state,
    item: {
      ...state.item,
      hasCloseStageProgress: true,
      activeStint: { ...state.item.activeStint, id: "a", status: "running", events: [] },
      stints: [],
    },
  } as DrawerState;
  const view = render(<CloseStageCard state={initial} onJump={() => {}} />);
  const approve = await screen.findByRole("button", { name: "Approve and move to Spec" });
  await userEvent.setup().click(approve);
  view.rerender(
    <CloseStageCard
      state={{ ...initial, item: { ...initial.item, activeStint: null } } as DrawerState}
      onJump={() => {}}
    />,
  );
  expect(fetcher).toHaveBeenCalledTimes(2);
  await act(async () => finish(response({ code: "close-failed", progress }, 409)));
  await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(2));
  expect(screen.getByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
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
  expect(fetcher).toHaveBeenCalledTimes(1);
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
  const file = within(card).getByRole("button", {
    name: new RegExp(`GLOSSARY.md.*${en.conversation.closeStage[kind]}`),
  });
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
  expect(within(progress).getAllByRole("listitem")).toHaveLength(4);
  expect(within(card).getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
  expect(within(card).getByText(en.conversation.closeStage.working)).toBeVisible();
  expect(within(card).getByRole("button", { name: "Retry" })).toBeDisabled();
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
    name: /Clarify gate/,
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

test("collapsed waiting card explains a preview failure before approval", async () => {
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

  expect(await screen.findByRole("alert")).toHaveTextContent(en.conversation.closeStage.loadFailed);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("region", { name: "Approve and move to Spec" })).toBeVisible();
});

test("a finished stint loads conditions while the bar is compact", () => {
  const fetcher = vi.spyOn(globalThis, "fetch");
  const finished = { ...state, item: { ...state.item, activeStint: null } } as DrawerState;
  render(<CloseStageCard state={finished} onJump={() => {}} />);
  expect(screen.getByRole("button", { name: /Clarify gate/ })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a close already starting opens the collapsed card", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(response(preview));
  const waiting = {
    ...state,
    item: { ...state.item, activeStint: { waiting: true } },
  } as DrawerState;
  const view = render(<CloseStageCard state={waiting} onJump={() => {}} />);
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.rerender(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByRole("region", { name: "Approve and move to Spec" })).toBeVisible();
});

test("ready banner shows the full handoff in a truncated description and detaches without a composer", () => {
  const finished = {
    ...state,
    item: {
      ...state.item,
      activeStint: null,
      stints: [{ stage: "clarify", handoff: { nextStep: "A long next step" } }],
    },
  } as unknown as DrawerState;
  render(<CloseStageCard state={finished} onJump={() => {}} />);
  const card = screen.getByRole("region", { name: "Approve and move to Spec" });
  expect(card).toHaveAttribute("data-composer-banner-surface", "detached");
  expect(within(card).getByText("A long next step")).toHaveAttribute("title", "A long next step");
  expect(within(card).getByText("A long next step")).toHaveAttribute("data-truncate");
  expect(within(card).queryByRole("button", { name: /Details/ })).toBeNull();
});

test("the first approval opens proposals without posting, then the second approves", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response(preview))
    .mockResolvedValueOnce(response({ stage: "spec" }));
  const waiting = {
    ...state,
    item: { ...state.item, activeStint: { finishing: false } },
  } as DrawerState;
  const user = userEvent.setup();
  render(<CloseStageCard state={waiting} onJump={() => {}} />);
  expect(await screen.findByText(en.conversation.closeStage.decisions(1, 1))).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Approve and move to Spec" }));
  expect(await screen.findByRole("checkbox", { name: "GLOSSARY.md" })).toBeVisible();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Confirm and approve" }));
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

test("loading and failed previews keep the banner and offer retry", async () => {
  let reject!: (error: Error) => void;
  vi.spyOn(globalThis, "fetch")
    .mockReturnValueOnce(
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
    )
    .mockResolvedValueOnce(response(preview));
  render(<CloseStageCard state={state} onJump={() => {}} />);
  const card = screen.getByRole("region", { name: "Approve and move to Spec" });
  expect(within(card).getByText(en.conversation.closeStage.loading)).toBeVisible();
  expect(card.querySelector(".animate-spin")).not.toBeNull();
  await act(async () => reject(new Error("offline")));
  expect(card).toHaveAttribute("data-variant", "error");
  await userEvent.setup().click(within(card).getByRole("button", { name: "Retry" }));
  expect(await within(card).findByRole("checkbox", { name: "GLOSSARY.md" })).toBeVisible();
});

test.each([
  ["permission-pending", "permission"],
  ["question-pending", "question"],
  ["reply-queued", "reply"],
  ["agent-working", "working"],
] as const)("%s explains the blocker and jumps to it", async (code, kind) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({ ...preview, blockers: [code], unresolved: null }),
  );
  const jump = vi.fn();
  render(<CloseStageCard state={state} onJump={jump} />);
  await screen.findByText(en.conversation.closeStage[kind === "reply" ? "queued" : kind]);
  expect(screen.getByRole("button", { name: "Approve and move to Spec" })).toBeDisabled();
  await userEvent.setup().click(screen.getByRole("button", { name: "Show request" }));
  expect(jump).toHaveBeenCalledWith(kind);
});

test("read-only approval explains why it is disabled", () => {
  const waiting = {
    ...state,
    githubReadOnly: true,
    item: { ...state.item, activeStint: { finishing: false } },
  } as DrawerState;
  render(<CloseStageCard state={waiting} onJump={() => {}} />);
  expect(screen.getByText(en.conversation.closeStage.readOnly)).toBeVisible();
  expect(screen.getByRole("button", { name: "Approve and move to Spec" })).toBeDisabled();
});

test("canClose false alone does not disable approval", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({ ...preview, canClose: false, unresolved: null }),
  );
  render(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByRole("button", { name: "Approve and move to Spec" })).toBeEnabled();
});

test("all step errors remain visible together", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      ...preview,
      unresolved: null,
      progress: {
        decisions: {},
        unresolvedConfirmed: false,
        steps: [
          { id: "handoff", status: "failed", error: "handoff-failed" },
          { id: "checkpoint", status: "failed", error: "no-checkpoint" },
        ],
      },
    }),
  );
  render(<CloseStageCard state={state} onJump={() => {}} />);
  expect(await screen.findByText(en.conversation.closeStage.handoffFailed)).toBeVisible();
  expect(screen.getByText(en.conversation.closeStage.noCheckpoint)).toBeVisible();
  expect(screen.getByRole("region", { name: "Approve and move to Spec" })).toHaveAttribute(
    "data-variant",
    "error",
  );
});

test.each([en, zhCN])("approval button names the stage and agent when it starts", async (t) => {
  const target = {
    ...state,
    t,
    agents: [{ id: "codex", displayName: "Codex" }],
    item: {
      ...state.item,
      activeStint: { ...state.item.activeStint, finishing: false, waiting: true },
      nextStageStart: { stage: "spec", agent: "codex", willStart: true },
    },
  } as unknown as DrawerState;
  render(<CloseStageCard state={target} onJump={() => {}} />);
  expect(
    screen.getByRole("button", {
      name: t.conversation.nextStart.approve(t === en ? "Spec" : "规格", "Codex"),
    }),
  ).toBeVisible();
});

test("approval button keeps move wording when no stint starts", () => {
  const target = {
    ...state,
    agents: [],
    item: {
      ...state.item,
      nextStageStart: { stage: "spec", agent: null, willStart: false, reason: "no-skill" },
    },
  } as unknown as DrawerState;
  render(<CloseStageCard state={target} onJump={() => {}} />);
  expect(screen.getByRole("button", { name: "Approve and move to Spec" })).toBeVisible();
});

test.each([
  ["All tickets (3)", "Approve and implement all tickets (3) · Codex", { kind: "all" }],
  [
    "This round (01, 03)",
    "Approve round · tickets 01, 03 · Codex",
    { kind: "round", tickets: [1, 3] },
  ],
  ["One ticket (01)", "Approve and start ticket 01 · Codex", { kind: "ticket", ticket: 1 }],
] as const)("approval sends selected scope %s", async (choice, label, scope) => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      options?.method === "POST"
        ? response({})
        : response({ blockers: [], proposals: [], unresolved: null }),
    );
  const ticket = (number: number, blockedBy: number[]) => ({
    number,
    blockedBy,
    status: "ready-for-agent",
    resolved: false,
    blocked: false,
    slug: String(number),
    title: `Ticket ${number}`,
    path: String(number),
    body: "",
    comments: [],
  });
  const target = {
    ...state,
    agents: [{ id: "codex", displayName: "Codex" }],
    item: {
      ...state.item,
      stage: "tickets",
      tickets: [ticket(1, []), ticket(2, [1]), ticket(3, [])],
      activeStint: { ...state.item.activeStint, finishing: false, waiting: true },
      nextStageStart: { stage: "implement", ticket: 1, agent: "codex", willStart: true },
    },
  } as unknown as DrawerState;
  render(<CloseStageCard state={target} onJump={() => {}} />);
  await userEvent.click(screen.getByRole("radio", { name: choice }));
  await userEvent.click(screen.getByRole("button", { name: "Included tickets" }));
  expect(screen.getByRole("button", { name: "Included tickets" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await userEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([, options]) =>
          options?.method === "POST" && JSON.parse(String(options.body)).scope.kind === scope.kind,
      ),
    ).toBe(true),
  );
  const call = fetcher.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(String(call?.[1]?.body)).scope).toEqual(scope);
});

test.each([en, zhCN])(
  "Review keeps independent blockers after a memory decision and invalidates an open override ($conversation.closeStage.failedWarning)",
  async (t) => {
    const labels = t.conversation.closeStage;
    const proposal = { ...preview.proposals[0], stintId: "review", before: "A", after: "B" };
    let saved = false;
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (init?.method === "POST") {
        expect(String(url)).toMatch(/memory-proposals\/decision$/);
        saved = true;
        return response({});
      }
      return response({
        blockers: [],
        proposals: saved ? [] : [proposal],
        unresolved: "Question 原文",
        requirements: [
          { id: "memory", ready: saved, label: { text: "Memory" }, action: { text: "Choose" } },
          { id: "checks", ready: false, label: { text: "Checks" }, action: { text: "Run" } },
        ],
      });
    });
    const command = { name: "Test", command: "test" };
    const review = {
      ...state,
      t,
      item: {
        ...state.item,
        stage: "review",
        activeStint: null,
        headCommit: "head",
        checkCommands: [command],
        checks: [{ ...command, commit: "head", status: "failed" }],
      },
    } as unknown as DrawerState;
    const card = (state: DrawerState) => (
      <CloseStageCard state={state} openRequest onJump={() => {}} />
    );
    const view = render(card(review));
    const user = userEvent.setup();
    const override = () => screen.queryByRole("button", { name: labels.approveFailed });
    await user.click(
      await screen.findByRole("button", { name: `${labels.saveMemory} · ${proposal.path}` }),
    );
    expect(saved).toBe(true);
    expect(screen.queryByRole("checkbox", { name: proposal.path })).toBeNull();
    expect(override()).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: labels.confirm }));
    expect(screen.queryByText(labels.failedWarning)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: labels.approveFailed }));
    await user.click(screen.getByRole("radio", { name: labels.failedReasons[3] }));
    await user.type(
      screen.getByRole("textbox", { name: labels.failedOtherDetails }),
      "Original reason",
    );
    view.rerender(
      card({
        ...review,
        item: {
          ...review.item,
          headCommit: "different",
          evidenceChangedPaths: { head: ["src/a.ts"] },
        },
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
    expect(override()).toBeNull();
    view.rerender(
      card({
        ...review,
        item: {
          ...review.item,
          checks: review.item.checks?.map((check) => ({ ...check, status: "running" })),
        },
      }),
    );
    expect(await screen.findByText(labels.checksRunning)).toBeVisible();
    expect(screen.queryByRole("button", { name: t.review.checks.run })).toBeNull();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  },
);

test.each(["memory-file-conflict", "proposals-changed", "other"])(
  "a failed memory save follows the current language without another submission (%s)",
  async (code) => {
    const proposal = { ...preview.proposals[0], stintId: "review" };
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) =>
      init?.method === "POST"
        ? response({ code }, 409)
        : response({
            ...preview,
            proposals: [proposal],
            requirements: [
              { id: "checks", ready: false, label: { text: "Checks" }, action: { text: "Run" } },
            ],
          }),
    );
    const card = (t: DrawerState["t"]) => (
      <CloseStageCard
        state={{ ...state, t, item: { ...state.item, stage: "review", activeStint: null } }}
        openRequest
        onJump={() => {}}
      />
    );
    const copy = (t: DrawerState["t"]) => {
      const labels = t.conversation.closeStage;
      return code === "memory-file-conflict"
        ? labels.memoryConflict(proposal.path)
        : code === "proposals-changed"
          ? labels.changed
          : labels.memoryFailed;
    };
    const view = render(card(en));
    const save = await screen.findByRole("button", {
      name: `${en.conversation.closeStage.saveMemory} · ${proposal.path}`,
    });
    await userEvent.setup().click(save);
    expect(await screen.findByText(copy(en))).toBeVisible();
    view.rerender(card(zhCN));
    expect(screen.getByText(copy(zhCN))).toBeVisible();
    expect(screen.queryByText(copy(en))).toBeNull();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  },
);

test("one pending question names its isolated ticket stint and confirms that exact source", async () => {
  const unresolvedItems = [{ stintId: "attempt-1", unresolved: "Which option?" }];
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      response({ blockers: [], proposals: [], unresolved: "Which option?", unresolvedItems }),
    )
    .mockResolvedValueOnce(response({ stage: "review" }));
  const item = {
    ...state.item,
    stage: "implement",
    stints: [
      { id: "attempt-1", stage: "implement", ticket: 1, ticketMerge: { state: "verified" } },
    ],
  };
  render(<CloseStageCard state={{ ...state, item } as DrawerState} onJump={() => {}} />);
  expect(await screen.findByText("Ticket 01 · Stint attempt-1")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: "Confirm and approve" }));
  expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body)).confirmedUnresolvedItems).toEqual(
    unresolvedItems,
  );
});

test.each([
  [en, "Approve and move to Spec"],
  [zhCN, "批准并进入规格"],
] as const)("keeps the card when approval did not advance (%s)", async (t, title) => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ ...preview, unresolved: null, proposals: [] }))
    .mockResolvedValueOnce(response({ stage: "clarify" }));
  render(<CloseStageCard state={{ ...state, t } as DrawerState} onJump={() => {}} />);
  const card = await screen.findByRole("region", { name: title });
  const button = within(card).getByRole("button", { name: title });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  expect(await within(card).findByRole("alert")).toHaveTextContent(
    t.conversation.closeStage.nothingApproved,
  );
  expect(card).toBeVisible();
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("the fix limit and a workflow without implementation in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        { id: "findings", ready: false, label: { text: "Findings" }, action: { text: "Decide" } },
      ],
    }),
  );
  const finding = {
    id: "one",
    axis: "Spec",
    severity: "major",
    path: "src/a.ts",
    line: 1,
    title: "one",
    body: "Details",
  };
  const item = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    stages: {},
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    reviewRound: { phase: "waiting", automatic: false, reason: "fix-limit", automaticFixes: 3 },
    stints: [
      {
        id: "review",
        stage: "review",
        status: "finished",
        findings: { commit: "abc", findings: [finding] },
      },
    ],
  };
  const props = {
    state: { ...state, item, t, workflows: builtInWorkflows, agents: [] } as unknown as DrawerState,
    openRequest: true,
    onJump: () => {},
  };
  const view = render(
    <LanguageProvider>
      <CloseStageCard {...props} />
    </LanguageProvider>,
  );
  expect(await screen.findByText(t.review.findings.limitCount(1))).toBeVisible();
  expect(
    screen.getByRole("button", { name: t.review.findings.sendSelected(1, "Codex") }),
  ).toBeEnabled();
  view.rerender(
    <LanguageProvider>
      <CloseStageCard
        {...props}
        state={{
          ...props.state,
          item: { ...props.state.item, sendBackReason: "no-implementation-stage" },
        }}
      />
    </LanguageProvider>,
  );
  expect(
    screen.queryByRole("button", { name: t.review.findings.sendSelected(1, "Codex") }),
  ).not.toBeInTheDocument();
  localStorage.removeItem("stintwork.language");
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("accepts several findings with one reason in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  const findings = ["one", "two"].map((id) => ({
    id,
    axis: "Spec",
    severity: "major",
    path: "src/a.ts",
    line: 1,
    title: id,
    body: "Details",
  }));
  const item = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    stages: {},
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    stints: [
      { id: "review", stage: "review", status: "finished", findings: { commit: "abc", findings } },
    ],
  };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) =>
    options?.method === "POST"
      ? response({ decisions: [] })
      : response({
          blockers: [],
          proposals: [],
          unresolved: null,
          requirements: [
            {
              id: "findings",
              ready: false,
              label: { text: "Findings" },
              action: { text: "Decide" },
            },
          ],
        }),
  );
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <CloseStageCard
        state={
          { ...state, item, t, workflows: builtInWorkflows, agents: [] } as unknown as DrawerState
        }
        openRequest
        onJump={() => {}}
      />
    </LanguageProvider>,
  );
  await user.click(await screen.findByRole("button", { name: t.review.findings.acceptSelected }));
  const dialog = screen.getByRole("dialog");
  await user.type(within(dialog).getByRole("textbox"), "Known");
  await user.click(within(dialog).getByRole("button", { name: t.review.findings.save }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("findings/decision"),
    expect.objectContaining({
      body: JSON.stringify({ ids: ["one", "two"], status: "accepted", reason: "Known" }),
    }),
  );
  localStorage.removeItem("stintwork.language");
});

test.each([en, zhCN])("explains a missing check command at the Review gate", async (t) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "checks",
          ready: false,
          label: { text: "Checks have not passed", code: "gate.checksMissing" },
          action: { text: "Run checks", code: "gate.runChecks" },
        },
      ],
    }),
  );
  const check = {
    name: "test",
    command: "pnpm test",
    status: "not-run" as const,
    notRun: "command-missing" as const,
    missingCommand: "pnpm",
    commit: "a".repeat(40),
    durationMs: 0,
    outputExcerpt: "",
  };
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: {
            ...state.item,
            stage: "review",
            activeStint: null,
            checks: [check],
            checkCommands: [{ name: check.name, command: check.command }],
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(await screen.findByText(t.review.checks.commandMissing("pnpm"))).toBeVisible();
});

test.each([en, zhCN])("explains a check start failure at the Review gate", async (t) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        {
          id: "checks",
          ready: false,
          label: { text: "Checks have not passed", code: "gate.checksMissing" },
          action: { text: "Run checks", code: "gate.runChecks" },
        },
      ],
    }),
  );
  const check = {
    name: "test",
    command: "test",
    status: "not-run" as const,
    notRun: "command-missing" as const,
    commit: "a".repeat(40),
    durationMs: 0,
    outputExcerpt: "shell unavailable",
  };
  render(
    <CloseStageCard
      state={
        {
          ...state,
          t,
          item: {
            ...state.item,
            stage: "review",
            activeStint: null,
            checks: [check],
            checkCommands: [{ name: check.name, command: check.command }],
          },
        } as DrawerState
      }
      onJump={() => {}}
    />,
  );
  expect(await screen.findByText(t.review.checks.checkStartFailed)).toBeVisible();
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("accepts a follow-up-only selection in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  const major = {
    id: "major",
    axis: "Spec",
    severity: "major",
    path: "src/a",
    line: 1,
    title: "Major",
    body: "Details",
  };
  const follow = { ...major, id: "follow", severity: "minor", title: "Follow-up" };
  const base = {
    id: "r",
    stage: "review",
    status: "finished",
    startedAt: "2026-01-01T00:00:00Z",
    checkpointCommit: "x",
    findings: { commit: "x", findings: [major] },
  };
  const fix = {
    ...base,
    id: "f",
    kind: "fix",
    startedAt: "2026-01-01T00:02:00Z",
    findings: undefined,
    findingIds: ["major"],
    cause: {
      stage: "review",
      commit: "x",
      automaticFix: { reviewStintId: "r", reportCommit: "x", reportDigest: "a".repeat(64) },
    },
  };
  const review = {
    ...base,
    id: "r2",
    startedAt: "2026-01-01T00:03:00Z",
    cause: { stage: "review", commit: "x", reReview: { fixStintId: "f" } },
    findings: {
      commit: "x",
      findings: [follow],
      earlier: [{ id: "major", status: "fixed", note: "Fixed" }],
    },
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      options?.method === "POST"
        ? response({ decisions: [] })
        : response({ blockers: [], proposals: [], unresolved: null, requirements: [] }),
    );
  const item = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    activeStint: null,
    headCommit: "x",
    stages: {},
    reviewDecisions: [],
    stints: [review, fix, base],
  };
  render(
    <LanguageProvider>
      <CloseStageCard
        state={
          { ...state, item, t, workflows: builtInWorkflows, agents: [] } as unknown as DrawerState
        }
        openRequest
        onJump={() => {}}
      />
    </LanguageProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: t.review.findings.followUps(1) }));
  await user.click(screen.getByRole("checkbox", { name: "Follow-up" }));
  await user.click(screen.getByRole("button", { name: t.review.findings.acceptSelected }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByRole("heading", { name: t.review.findings.acceptCount(1) }),
  ).toBeVisible();
  expect(within(dialog).getByRole("listitem")).toHaveTextContent("Follow-up");
  await user.type(within(dialog).getByRole("textbox"), "Reason");
  await user.click(within(dialog).getByRole("button", { name: t.review.findings.save }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining("findings/decision"),
    expect.objectContaining({
      body: JSON.stringify({ ids: ["follow"], status: "accepted", reason: "Reason" }),
    }),
  );
  localStorage.removeItem("stintwork.language");
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("labels checks for the current commit in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    response({
      blockers: [],
      proposals: [],
      unresolved: null,
      requirements: [
        { id: "checks", ready: false, label: { text: "Checks" }, action: { text: "Run" } },
      ],
    }),
  );
  const item = { ...state.item, stage: "review", activeStint: null, headCommit: "abc", checks: [] };
  const make = (value: typeof item) => (
    <LanguageProvider>
      <CloseStageCard
        state={{ ...state, item: value, t } as unknown as DrawerState}
        onJump={() => {}}
      />
    </LanguageProvider>
  );
  const view = render(make(item));
  expect(await screen.findByRole("button", { name: t.review.findings.runChecks })).toBeVisible();
  view.rerender(
    make({ ...item, checks: [{ name: "Test", status: "failed", commit: "abc" }] as never[] }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: t.review.findings.runAgain })).toBeVisible(),
  );
  localStorage.removeItem("stintwork.language");
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("Review check summaries in %s", async (language, t) => {
  localStorage.setItem("stintwork.language", language);
  const requirement = {
    id: "checks",
    ready: false,
    label: { text: "Checks", code: "gate.checksMissing" },
    action: { text: "Run checks" },
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    response({ blockers: [], proposals: [], unresolved: null, requirements: [requirement] }),
  );
  const baseCheck = { command: "test", commit: "abc", durationMs: 1, outputExcerpt: "" };
  const baseItem = {
    ...state.item,
    workflow: "feature",
    stage: "review",
    stages: {},
    activeStint: null,
    headCommit: "abc",
    reviewDecisions: [],
    stints: [
      {
        id: "review",
        stage: "review",
        status: "finished",
        findings: { commit: "abc", findings: [] },
      },
    ],
  };
  const renderState = (
    checks: unknown[],
    commands: { name: string; command: string }[],
    extra: object = {},
  ) => (
    <LanguageProvider>
      <CloseStageCard
        state={
          {
            ...state,
            t,
            item: { ...baseItem, checks, checkCommands: commands, ...extra },
            workflows: builtInWorkflows,
            agents: [],
          } as unknown as DrawerState
        }
        openRequest
        onJump={() => {}}
      />
    </LanguageProvider>
  );
  const commands = [
    { name: "Test", command: "test" },
    { name: "Lint", command: "test" },
  ];
  const view = render(
    renderState(
      commands.map(({ name }) => ({ ...baseCheck, name, status: "failed" })),
      commands,
    ),
  );
  expect(
    await screen.findByText(t.conversation.closeStage.failedCheckSummary(2, "Test, Lint")),
  ).toBeVisible();
  view.rerender(renderState([], commands));
  expect(await screen.findByText(t.conversation.closeStage.checksNotRunSummary)).toBeVisible();
  view.rerender(renderState([{ ...baseCheck, name: "Test", status: "running" }], [commands[0]]));
  expect(await screen.findByText(t.conversation.closeStage.checksRunning)).toBeVisible();
  view.rerender(
    renderState(
      [
        {
          ...baseCheck,
          name: "Test",
          status: "not-run",
          notRun: "command-missing",
          missingCommand: "pnpm",
        },
      ],
      [commands[0]],
    ),
  );
  expect(await screen.findByText(t.review.checks.commandMissing("pnpm"))).toBeVisible();
  view.rerender(
    renderState(
      [{ ...baseCheck, name: "Test", status: "not-run", notRun: "command-missing" }],
      [commands[0]],
    ),
  );
  expect(await screen.findByText(t.review.checks.checkStartFailed)).toBeVisible();
  const finding = {
    id: "f",
    axis: "Spec",
    severity: "major",
    path: "src/a",
    line: 1,
    title: "Finding",
    body: "Details",
  };
  view.rerender(
    renderState([{ ...baseCheck, name: "Test", status: "failed" }], [commands[0]], {
      stints: [
        {
          id: "review",
          stage: "review",
          status: "finished",
          findings: { commit: "abc", findings: [finding] },
        },
      ],
    }),
  );
  expect(
    await screen.findByText(t.conversation.closeStage.checksAlsoFailed("Test"), { exact: false }),
  ).toBeVisible();
  localStorage.removeItem("stintwork.language");
});
