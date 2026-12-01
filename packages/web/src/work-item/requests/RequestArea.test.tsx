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
  expect(within(area).getByRole("button", { name: "Finish stint" })).toBeDisabled();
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
  expect(within(queue).getAllByRole("article")).toHaveLength(snapshot.attentionItems.length + 1);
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
  await user.click(
    within(screen.getByRole("dialog", { name: /^Needs you/ })).getByRole("button", {
      name: /Recovery/,
    }),
  );
  expect(await screen.findByRole("region", { name: "Conversation" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Requests" })).toHaveTextContent("What next?");
  view.unmount();
  window.history.replaceState(null, "", "/");
});

test.each(["en", "zh-CN"] as const)(
  "%s gate points to pending proposals without repeating its hint",
  async (language) => {
    const { summarizeStint } = await import("@stintwork/core");
    const { LanguageProvider, languageStorageKey } = await import("../../i18n/language");
    const { en } = await import("../../i18n/en");
    const { zhCN } = await import("../../i18n/zh-CN");
    const t = language === "en" ? en : zhCN;
    localStorage.setItem(languageStorageKey, language);
    const stint = {
      ...recoveryStint("resumed"),
      stage: "clarify",
      status: "finished" as const,
      endedAt: "2026-10-26T11:00:00Z",
      checkpointCommit: "abc123",
      handoff: {
        stint: "recovery-stint",
        agent: "codex" as const,
        stoppedAt: "Done",
        unresolved: "Question?",
        nextStep: "Approve",
      },
    };
    const snapshot = recoverySnapshot(stint);
    const item = snapshot.workItems[0];
    item.workflow = "feature";
    item.stage = "clarify";
    item.activeStint = null;
    item.stints = [summarizeStint(stint)];
    item.memoryProposals = ["GLOSSARY.md", "AGENTS.md"].map((path) => ({
      kind: "memory-proposal" as const,
      id: path,
      workItem: item.slug,
      stintId: stint.id,
      agent: stint.agent,
      ticket: null,
      title: path,
      details:
        "Accept this project memory change, or reject it to restore the file to the stint's base commit.",
      raisedAt: stint.endedAt,
      path,
      diff: "+change",
      baseCommit: "base",
      checkpointCommit: "head",
    }));
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ stint })));
    window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
    const user = userEvent.setup();
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    const area = screen.getByRole("region", { name: t.conversation.requests });
    expect(
      within(area).getByRole("status", { name: t.conversation.requestCount(1, 3) }),
    ).toHaveTextContent("1 / 3");
    expect(area).not.toHaveTextContent("Accept this project memory change");
    await user.click(within(area).getByRole("button", { name: t.conversation.nextRequest }));
    await user.click(within(area).getByRole("button", { name: t.conversation.nextRequest }));
    expect(
      within(area).getByRole("status", { name: t.conversation.requestCount(3, 3) }),
    ).toHaveTextContent("3 / 3");
    expect(within(area).getByText(t.conversation.memoryPending(2))).toBeVisible();
    expect(within(area).getAllByText(t.conversation.decideMemoryHere)).toHaveLength(1);
    expect(area).not.toHaveTextContent(language === "en" ? "in Needs you" : "在待你处理列表中");
    await user.click(within(area).getByRole("button", { name: t.conversation.reviewMemoryHere }));
    expect(within(area).getByText("GLOSSARY.md")).toHaveFocus();
    expect(area.querySelectorAll('[data-slot="card"]')).toHaveLength(0);
    view.unmount();
    fetcher.mockRestore();
    localStorage.removeItem(languageStorageKey);
    window.history.replaceState(null, "", "/");
  },
);

test("each proposal has independent pending and submitted state", async () => {
  const { summarizeStint } = await import("@stintwork/core");
  const finished = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "head",
  };
  const snapshot = recoverySnapshot(finished);
  const item = snapshot.workItems[0];
  item.stints = [summarizeStint(finished)];
  item.activeStint = null;
  item.memoryProposals = ["GLOSSARY.md", "AGENTS.md"].map((path) => ({
    kind: "memory-proposal" as const,
    id: path,
    workItem: item.slug,
    stintId: finished.id,
    agent: finished.agent,
    ticket: null,
    title: path,
    details: "",
    raisedAt: finished.endedAt,
    path,
    diff: "+change",
    baseCommit: "base",
    checkpointCommit: "head",
  }));
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(String(url).includes("memory-proposals") ? {} : { stint: finished }),
        ),
    );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const area = screen.getByRole("region", { name: "Requests" });
  expect(within(area).getByText("GLOSSARY.md")).toBeVisible();
  await user.click(within(area).getByRole("button", { name: "Accept memory proposal" }));
  expect(within(area).getByRole("button", { name: "Reject memory proposal" })).toBeDisabled();
  item.memoryProposals = item.memoryProposals.slice(1);
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  expect(within(area).getByText("AGENTS.md")).toBeVisible();
  expect(within(area).getByRole("button", { name: "Reject memory proposal" })).toBeEnabled();
  expect(
    within(area)
      .getByRole("button", { name: "Reject memory proposal" })
      .closest("[data-request-actions]"),
  ).not.toBeNull();
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
