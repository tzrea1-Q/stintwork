// SPDX-License-Identifier: Apache-2.0

import { builtInWorkflows, type StartIntent } from "@stintwork/core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import type { DrawerState } from "../useDrawerState";
import { NextStartBanner } from "./NextStartBanner";

const intent: StartIntent = {
  workItem: "first",
  cause: { stage: "clarify", commit: "abc" },
  targetStage: "spec",
  agent: "codex",
  settings: { permissionLevel: "ask" },
  startId: "start",
  state: "starting",
  attempts: [{ id: "attempt" }],
};
const state = {
  item: { slug: "first", activeStint: null, nextStart: intent },
  workflow: builtInWorkflows.feature,
  agents: [
    {
      id: "codex",
      displayName: "Codex",
      capabilities: { authenticationRequired: { loginCommand: "codex login" } },
    },
  ],
  t: en,
} as unknown as DrawerState;
afterEach(() => vi.restoreAllMocks());

test.each([en, zhCN])("starting is quiet and hides when its stint appears", (t) => {
  const view = render(<NextStartBanner state={{ ...state, t }} />);
  expect(screen.getByRole("status")).toHaveTextContent(
    t.conversation.nextStart.starting(t === en ? "Spec" : "规格", "Codex"),
  );
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(
    <NextStartBanner
      state={{ ...state, t, item: { ...state.item, activeStint: { id: "attempt" } as never } }}
    />,
  );
  expect(screen.queryByRole("status")).toBeNull();
});

test("a folded preparation failure keeps the reason and retry in reach", () => {
  const item = {
    ...state.item,
    stints: [{ id: "attempt", status: "preparation-failed" } as never],
    nextStart: { ...intent, state: "failed" as const, lastFailure: { code: "preparation-failed" } },
  };
  const view = render(<NextStartBanner state={{ ...state, item }} />);
  expect(screen.getByText(en.conversation.nextStart.preparationFailed)).toBeVisible();
  expect(screen.getByRole("button", { name: en.conversation.nextStart.retry })).toBeEnabled();
  const nextStart = { ...item.nextStart, state: "uncertain" as const };
  view.rerender(<NextStartBanner state={{ ...state, item: { ...item, nextStart } }} />);
  expect(screen.getByText(en.conversation.nextStart.uncertain)).toBeVisible();
});

test.each([en, zhCN])("a moved checkpoint explains the manual Review and offers no retry", (t) => {
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "failed" as const, lastFailure: { code: "checkpoint-moved" } },
  };
  render(<NextStartBanner state={{ ...state, item, t }} />);
  expect(screen.getByText(t.conversation.nextStart.checkpointMoved)).toBeVisible();
  expect(screen.queryByRole("button", { name: t.conversation.nextStart.retry })).toBeNull();
});

test.each([
  ["login-required", "login"],
  ["agent-not-prepared", "notPrepared"],
  ["agent-unavailable", "unavailable"],
  ["preparation-failed", "preparationFailed"],
  ["start-failed", "startFailed"],
  ["approval-stale", "stale"],
] as const)("shows %s failure and its action", (code, key) => {
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "failed" as const, lastFailure: { code } },
  };
  render(<NextStartBanner state={{ ...state, item }} />);
  expect(screen.getByText(en.conversation.nextStart[key])).toBeVisible();
  expect(!!screen.queryByRole("button", { name: "Retry" })).toBe(
    code !== "approval-stale" && code !== "agent-not-prepared",
  );
  if (code === "agent-not-prepared")
    expect(screen.getByRole("button", { name: "Prepare and start" })).toBeVisible();
  if (code === "login-required") expect(screen.getByText("codex login")).toBeVisible();
});

test("uncertain retry shows the server refusal and succeeds on retry", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "attempt-active-or-unknown" }), { status: 409 }),
    )
    .mockResolvedValueOnce(new Response("{}", { status: 202 }));
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "uncertain" as const, lastFailure: { code: "unknown" } },
  };
  render(<NextStartBanner state={{ ...state, item }} />);
  expect(screen.getByText(en.conversation.nextStart.uncertain)).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(en.conversation.nextStart.retryActive);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(screen.getByText(en.conversation.nextStart.starting("Spec", "Codex"))).toBeVisible();
});

test("a conflict fix starts after one source confirmation", async () => {
  const preparation = {
    agent: "codex",
    source: "installed",
    reason: "compatible",
    phase: "selected",
    adapterVersion: "2.1.1",
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "agent-not-prepared", preparation }), { status: 409 }),
    )
    .mockResolvedValueOnce(new Response("{}", { status: 202 }));
  const item = {
    ...state.item,
    nextStart: {
      ...intent,
      kind: "fix" as const,
      cause: {
        ...intent.cause,
        mergeConflicts: { mainBranch: "main", mainCommit: "abc", paths: ["code.txt"] },
      },
      state: "blocked" as const,
      lastFailure: { code: "agent-not-prepared" },
    },
  };
  render(<NextStartBanner state={{ ...state, item }} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: en.stints.preparation.confirm }));
  expect(await screen.findByText(/2\.1\.1/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: en.stints.preparation.confirm }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string)).toEqual({
    confirm: true,
    preparation,
  });
  expect(screen.getByRole("status")).toHaveTextContent("Starting a fix");
});

test.each([
  [en, false],
  [zhCN, false],
  [en, true],
  [zhCN, true],
] as const)(
  "prepares only after confirmation and follows the snapshot (case %#)",
  async (t, paused) => {
    const preparation = {
      agent: "codex",
      source: "bundled",
      reason: "missing",
      phase: "selected",
      adapterVersion: "2.1.1",
      downloadBytes: 136113744,
    };
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "agent-not-prepared", preparation }), { status: 409 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "preparation-failed" }), { status: 409 }),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 202 }));
    const item = {
      ...state.item,
      nextStart: {
        ...intent,
        state: "failed" as const,
        lastFailure: { code: "agent-not-prepared" },
      },
      sequence: paused
        ? {
            state: "paused" as const,
            reason: "start-failed" as const,
            ticket: 1,
            failure: "agent-not-prepared",
          }
        : undefined,
    };
    const user = userEvent.setup();
    const view = render(<NextStartBanner state={{ ...state, item, t }} />);
    await user.click(screen.getByRole("button", { name: t.stints.preparation.confirm }));
    expect(fetcher.mock.calls[0][0]).toBe(
      `/api/work-items/first/${paused ? "sequence/resume" : "next-start/retry"}`,
    );
    expect(JSON.parse(fetcher.mock.calls[0][1]?.body as string)).toEqual({});
    expect(
      await screen.findByText(`${t.stints.preparation.source}: ${t.stints.preparation.bundled}`),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: t.stints.preparation.confirm })).toHaveFocus();
    expect(screen.getByText(/2\.1\.1/)).toBeVisible();
    expect(screen.getByText(t.stints.preparation.bundledNotice(136))).toBeVisible();
    await user.click(screen.getByRole("button", { name: t.stints.preparation.confirm }));
    expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string)).toEqual({
      confirm: true,
      preparation,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t.conversation.nextStart.retryFailed,
    );
    const other = t === en ? zhCN : en;
    view.rerender(<NextStartBanner state={{ ...state, item, t: other }} />);
    expect(screen.getByRole("alert")).toHaveTextContent(other.conversation.nextStart.retryFailed);
    view.rerender(<NextStartBanner state={{ ...state, item, t }} />);
    await user.click(screen.getByRole("button", { name: t.stints.preparation.confirm }));
    view.rerender(
      <NextStartBanner state={{ ...state, t, item: { ...item, nextStart: intent } }} />,
    );
    expect(
      screen.getByText(t.conversation.nextStart.starting(t === en ? "Spec" : "规格", "Codex")),
    ).toBeVisible();
  },
);

test("shows the installed adapter download notice", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        code: "agent-not-prepared",
        preparation: { source: "installed", reason: "compatible", adapterVersion: "2.1.1" },
      }),
      { status: 409 },
    ),
  );
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "failed" as const, lastFailure: { code: "agent-not-prepared" } },
  };
  render(<NextStartBanner state={{ ...state, item }} />);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: en.stints.preparation.confirm }));
  expect(await screen.findByText(en.stints.preparation.installedNotice)).toBeVisible();
});

test("the work item footer shows a failed start without an active stint", async () => {
  const { Board } = await import("../../Board");
  const { recoverySnapshot } = await import("../../recovery-test-fixtures");
  const snapshot = recoverySnapshot();
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "spec";
  item.column = "spec";
  item.activeStint = null;
  item.nextStart = {
    ...intent,
    workItem: item.slug,
    state: "failed",
    lastFailure: { code: "start-failed" },
  };
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 503 }));
  const view = render(<Board snapshot={snapshot} />);
  expect(await screen.findByText(en.conversation.nextStart.startFailed)).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});

test("ready without attempts stays visible, and an already-recorded stint hides progress", () => {
  const item = {
    ...state.item,
    stints: [],
    nextStart: { ...intent, state: "ready" as const, attempts: [] },
  };
  const view = render(<NextStartBanner state={{ ...state, item }} />);
  expect(screen.getByText(en.conversation.nextStart.starting("Spec", "Codex"))).toBeVisible();
  view.rerender(
    <NextStartBanner
      state={{
        ...state,
        item: {
          ...item,
          stints: [{ id: "attempt", status: "finished" } as never],
          nextStart: intent,
        },
      }}
    />,
  );
  expect(screen.queryByRole("status")).toBeNull();
});

test("a retry refused as stale explains why and removes Retry", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ code: "approval-stale" }), { status: 409 }),
  );
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "blocked" as const, lastFailure: { code: "login-required" } },
  };
  render(<NextStartBanner state={{ ...state, item }} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(en.conversation.nextStart.retryStale);
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
});

test("the login command can be copied", async () => {
  const item = {
    ...state.item,
    nextStart: { ...intent, state: "blocked" as const, lastFailure: { code: "login-required" } },
  };
  const user = userEvent.setup();
  render(<NextStartBanner state={{ ...state, item }} />);
  await user.click(screen.getByRole("button", { name: en.conversation.nextStart.copy }));
  expect(await navigator.clipboard.readText()).toBe("codex login");
  expect(screen.getByRole("button", { name: en.conversation.nextStart.copied })).toBeVisible();
});

test.each([en, zhCN])("fix intent describes its findings while starting and after failure", (t) => {
  const fix = {
    ...intent,
    kind: "fix" as const,
    findingIds: ["one", "two"],
    targetStage: "review",
  };
  const view = render(
    <NextStartBanner state={{ ...state, t, item: { ...state.item, nextStart: fix } }} />,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    t === en ? "Starting a fix of 2 findings · Codex" : "正在启动修复 2 项审查发现 · Codex",
  );
  view.rerender(
    <NextStartBanner
      state={{
        ...state,
        t,
        item: {
          ...state.item,
          nextStart: { ...fix, state: "failed", lastFailure: { code: "start-failed" } },
        },
      }}
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    t === en ? "Could not start a fix of 2 findings · Codex" : "无法启动修复 2 项审查发现 · Codex",
  );
  expect(screen.getByRole("button", { name: t.conversation.nextStart.retry })).toBeVisible();
});

test("a new failure code replaces retry progress even if the intent stays failed", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 202 }));
  const failed = { ...intent, state: "failed" as const, lastFailure: { code: "start-failed" } };
  const view = render(
    <NextStartBanner state={{ ...state, item: { ...state.item, nextStart: failed } }} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(screen.getByText(en.conversation.nextStart.starting("Spec", "Codex"))).toBeVisible();
  view.rerender(
    <NextStartBanner
      state={{
        ...state,
        item: {
          ...state.item,
          nextStart: { ...failed, lastFailure: { code: "agent-not-prepared" } },
        },
      }}
    />,
  );
  expect(screen.getByText(en.conversation.nextStart.notPrepared)).toBeVisible();
});

test.each(["agent-not-prepared", "login-required", "start-failed"] as const)(
  "paused sequence identifies its ticket and exposes %s recovery",
  (code) => {
    const item = {
      ...state.item,
      sequence: {
        state: "paused" as const,
        reason: "start-failed" as const,
        ticket: 3,
        failure: code,
      },
      nextStart: { ...intent, state: "failed" as const, lastFailure: { code } },
    };
    render(<NextStartBanner state={{ ...state, item }} />);
    expect(screen.getByText(en.conversation.sequence.startFailed("03"))).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: code === "agent-not-prepared" ? "Prepare and start" : "Retry",
      }),
    ).toBeVisible();
    if (code === "login-required") expect(screen.getByText("codex login")).toBeVisible();
  },
);
