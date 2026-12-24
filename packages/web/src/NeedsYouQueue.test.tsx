// SPDX-License-Identifier: Apache-2.0

import { type AttentionItem, deriveAttentionItems } from "@stintwork/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  attentionOptions,
  attentionProfile,
  attentionSnapshot,
  loginAttentionProfile,
  mixedAttentionSnapshot,
} from "./attention-test-fixtures";
import { Board } from "./Board";
import { en } from "./i18n/en";
import { LanguageProvider, languageStorageKey, useLanguage } from "./i18n/language";
import { zhCN } from "./i18n/zh-CN";
import { sortAttentionItems } from "./NeedsYouQueue";
import { recoverySnapshot, recoveryStint } from "./recovery-test-fixtures";
import { StintStream } from "./StintStream";

beforeEach(() => {
  window.history.replaceState(null, "", "/?view=pipeline");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

test.each(["en", "zh-CN"] as const)(
  "Needs you names the next stage and agent (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    const previous = {
      ...recoveryStint("resumed"),
      stage: "clarify",
      status: "finished" as const,
      endedAt: "2026-10-26T11:00:00Z",
    };
    const snapshot = recoverySnapshot(previous);
    const item = snapshot.workItems[0];
    item.workflow = "feature";
    item.stage = "spec";
    item.column = "spec";
    item.activeStint = null;
    item.stints = [previous];
    item.stages.clarify = {
      approved: { by: "Developer", at: "2026-10-26T12:00:00Z", commit: "abcdef0123456789" },
    };
    snapshot.attentionItems = [];
    render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: new RegExp(t.topBar.needsYou) }));
    expect(
      screen.getByRole("heading", {
        name: t.conversation.startStage(language === "en" ? "Spec" : "规格"),
      }),
    ).toBeVisible();
    expect(
      screen.getByText(`Codex · ${t.conversation.stageOutput.spec}`, { exact: true }),
    ).toBeVisible();
    expect(
      screen.queryByText(t.conversation.startHint(language === "en" ? "Spec" : "规格", "Codex"), {
        exact: false,
      }),
    ).toBeNull();
  },
);

test.each(["en", "zh-CN"] as const)(
  "Needs you separates warnings from attention and handles every empty state (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    const snapshot = attentionSnapshot();
    const warning = {
      path: `.scratch/${"long-path/".repeat(30)}spec.md`,
      message: `Original warning 原文\n${"long-detail".repeat(80)}`,
    };
    const user = userEvent.setup();
    const { rerender } = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    for (const [items, warnings] of [
      [true, true],
      [false, true],
      [true, false],
      [false, false],
    ]) {
      const next = {
        ...snapshot,
        attentionItems: items ? snapshot.attentionItems : [],
        workItems: items
          ? snapshot.workItems
          : snapshot.workItems.map((item) => ({ ...item, activeStint: null, memoryProposals: [] })),
        warnings: warnings ? [warning] : [],
      };
      rerender(
        <LanguageProvider>
          <Board snapshot={next} />
        </LanguageProvider>,
      );
      const count = next.attentionItems.length;
      const trigger = screen.getByRole("button", {
        name: `${t.topBar.needsYou} ${count}${warnings ? ` · ${t.warningCallout.title(1)}` : ""}`,
      });
      expect(Boolean(trigger.querySelector("[data-warning-dot]"))).toBe(warnings);
      await user.click(trigger);
      const sheet = await screen.findByRole("dialog", { name: `${t.needsYou.heading} ${count}` });
      const section = within(sheet).queryByRole("region", { name: t.topBar.projectWarnings });
      expect(Boolean(section)).toBe(warnings);
      if (section) {
        expect(within(section).getByText(warning.path)).toHaveAttribute("title", warning.path);
        expect(within(section).getByText("Original warning 原文", { exact: true })).toBeVisible();
        const detail = within(section).getByText(`${warning.path}: ${warning.message}`, {
          normalizer: (text) => text,
        });
        expect(detail).not.toBeVisible();
        await user.click(within(section).getByText(t.warningCallout.details));
        expect(detail).toBeVisible();
        await user.click(within(section).getByText(t.warningCallout.details));
        expect(detail).not.toBeVisible();
        expect(within(section).queryByRole("article")).not.toBeInTheDocument();
        expect(section.classList.contains("border-t")).toBe(items);
        if (items)
          expect(
            within(sheet).getAllByRole("article")[0].compareDocumentPosition(section) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ).toBeTruthy();
      }
      expect(Boolean(within(sheet).queryByText(t.needsYou.empty))).toBe(!items);
      if (!items && section)
        expect(
          within(sheet).getByText(t.needsYou.empty).compareDocumentPosition(section) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(trigger).toHaveFocus());
    }
  },
);

test("Needs you contains keyboard focus, dismisses outside and restores its opener", async () => {
  const user = userEvent.setup();
  const { container } = render(<Board snapshot={attentionSnapshot()} />);
  const trigger = screen.getByRole("button", { name: "Needs you 1" });
  await user.click(trigger);
  const queue = screen.getByRole("dialog", { name: "Needs you 1" });
  expect(container).not.toContainElement(queue);
  const close = within(queue).getByRole("button", { name: "Close Needs you" });
  expect(close).toHaveFocus();
  await user.tab({ shift: true });
  expect(queue).toContainElement(document.activeElement as HTMLElement);
  await user.tab();
  expect(close).toHaveFocus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard("{Enter}");
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.pointerDown(document.body);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
});

test("keyboard navigation from Needs you focuses the drawer, then returns to the work item", async () => {
  const user = userEvent.setup();
  render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  screen.getByRole("button", { name: "First work item · first" }).focus();
  await user.keyboard("{Enter}");
  const close = await screen.findByRole("button", { name: "Close work item" });
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-permission-primary"));
  expect(screen.queryByRole("dialog", { name: "Needs you 1" })).not.toBeInTheDocument();
  await user.click(close);
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-work-item", "first"));
});

test("selecting the open work item from Needs you returns focus to its permission", async () => {
  const user = userEvent.setup();
  render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: /First work item/ }));
  const drawer = screen.getByRole("main", { name: "First work item" });
  expect(
    within(drawer).queryByRole("button", { name: en.needsYou.pendingPermissions }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: en.needsYou.pendingPermissions }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  const queue = screen.getByRole("dialog", { name: "Needs you 1" });
  await user.click(within(queue).getByRole("button", { name: "First work item · first" }));
  expect(screen.queryByRole("dialog", { name: "Needs you 1" })).not.toBeInTheDocument();
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-permission-primary"));
});

test("permission answer refusals retain their code through the queue", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          reason: "This permission request's stint has ended.",
          reasonMessage: { code: "permission.stintEnded" },
        }),
        { status: 409 },
      ),
    ),
  );
  render(
    <LanguageProvider>
      <Board snapshot={attentionSnapshot()} />
    </LanguageProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "待你处理 1" }));
  await user.click(screen.getByRole("button", { name: new RegExp(attentionOptions[0].name) }));
  expect(screen.getByRole("alert")).toHaveTextContent("此权限请求所属的 Stint 已结束。");
  expect(screen.getByRole("alert")).not.toHaveTextContent("Error:");
});

test("login attention translates authored agent diagnostics and preserves the login command", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const snapshot = mixedAttentionSnapshot({
    ...loginAttentionProfile,
    availability: {
      available: false,
      kind: "login-required",
      reason: {
        text: "Claude Code authentication required. Sign in with claude auth login, then start another stint.",
        code: "agent.loginRequired",
        params: { agent: "Claude Code", command: "claude auth login" },
      },
    },
  });
  render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "待你处理 4" }));
  expect(
    screen.getByText(
      "Claude Code 需要身份验证。请运行 claude auth login 登录，然后开始新的 Stint。",
    ),
  ).toBeInTheDocument();
});

test("the queue shows command and paths, with full permission JSON behind a disclosure", async () => {
  const snapshot = attentionSnapshot();
  const item = snapshot.attentionItems[0];
  if (item.kind !== "permission") throw new Error("Expected a permission item.");
  item.details = JSON.stringify(
    {
      rawInput: { command: "wc greeting.txt", cwd: "/worktree" },
      locations: [{ path: "/worktree/greeting.txt" }],
    },
    null,
    2,
  );
  render(<Board snapshot={snapshot} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  const queue = within(screen.getByRole("dialog"));
  expect(queue.getByText("wc greeting.txt", { selector: "pre" })).toBeInTheDocument();
  expect(queue.getByText("/worktree", { selector: "code" })).toBeInTheDocument();
  expect(queue.getByText("/worktree/greeting.txt", { selector: "code" })).toBeInTheDocument();
  const disclosure = queue.getByText("Full permission JSON").closest("details");
  expect(disclosure).not.toHaveAttribute("open");
  await user.click(queue.getByText("Full permission JSON"));
  expect(disclosure).toHaveAttribute("open");
  expect(
    within(disclosure as HTMLElement).getByText(item.details, {
      selector: "pre",
      normalizer: (text) => text,
    }),
  ).toBeInTheDocument();
});

test.each([attentionProfile, loginAttentionProfile])(
  "all attention renderers coexist in derived order with availability $availability",
  async (profile) => {
    const user = userEvent.setup();
    const snapshot = mixedAttentionSnapshot(profile);
    render(<Board snapshot={snapshot} />);
    const title = `Needs you ${snapshot.attentionItems.length}`;
    await user.click(screen.getByRole("button", { name: title }));
    const queue = within(screen.getByRole("dialog", { name: title }));
    const articles = queue
      .getAllByRole("article")
      .filter((article) => article.classList.contains("attention-item"));
    expect(articles.map((article) => article.getAttribute("aria-label"))).toEqual(
      sortAttentionItems(snapshot.attentionItems).map(({ title }) => title),
    );
    expect(within(articles[0]).getByRole("button", { name: /Yes, proceed/ })).toBeEnabled();
    const gate = articles.find((article) =>
      article.getAttribute("aria-label")?.includes("ready to approve"),
    );
    const handoff = articles.find(
      (article) => article.getAttribute("aria-label") === "Unresolved handoff",
    );
    if (!gate || !handoff) throw new Error("Expected gate and handoff");
    expect(within(gate).getByRole("button", { name: "Approve Implement" })).toBeEnabled();
    expect(within(handoff).getByRole("textbox", { name: "Developer note" })).toBeInTheDocument();
    expect(within(handoff).getByRole("button", { name: "Dismiss" })).toBeEnabled();
    if (profile.availability?.kind === "login-required") {
      expect(
        within(
          articles.find(
            (article) => article.getAttribute("data-attention-kind") === "login-required",
          ) as HTMLElement,
        ).getByText("test-agent login", { selector: "code" }),
      ).toBeInTheDocument();
      expect(
        within(
          articles.find(
            (article) => article.getAttribute("data-attention-kind") === "login-required",
          ) as HTMLElement,
        ).getByRole("button", { name: "Refresh agent availability" }),
      ).toBeEnabled();
    }
  },
);

test("Needs you opens a slide-over with source, waiting time, full command and path; counts and badges follow snapshots", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Board snapshot={attentionSnapshot()} />);
  expect(document.title).toBe("Permission requests need your attention · (1) Project · Stintwork");
  const card = within(screen.getByRole("article", { name: /^first:/ }));
  expect(card.getByText("Waiting for approval")).toHaveTextContent("Waiting for approval");
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  const queue = screen.getByRole("dialog", { name: "Needs you 1" });
  expect(screen.getByRole("button", { name: "Close Needs you" })).toHaveFocus();
  expect(within(queue).getByText(/Test Agent · Ticket 01/)).toBeInTheDocument();
  expect(within(queue).getByText(/Ticket 01 · Stint/)).toHaveTextContent("stint");
  expect(within(queue).getByText(/Waiting/, { selector: "time" })).toHaveAttribute(
    "datetime",
    "2026-10-09T10:15:00Z",
  );
  expect(within(queue).getByText(/pnpm test --filter/).textContent).toBe(
    "pnpm test --filter /full/path/to/project\n/full/path/to/file.ts",
  );
  expect(within(queue).getByText("Declining ends the agent’s turn.")).toBeInTheDocument();
  rerender(<Board snapshot={attentionSnapshot([])} />);
  expect(screen.getByRole("button", { name: "Needs you 0", hidden: true })).toBeInTheDocument();
  expect(document.title).toBe("Project · Stintwork");
  expect(card.queryByText("Waiting for approval")).not.toBeInTheDocument();
  expect(within(queue).getByText("Nothing needs you right now.")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Needs you 0" })).toHaveFocus());
});

test.each(attentionOptions)(
  "the queue forwards the agent's $name option and disables answers until acknowledged",
  async (option) => {
    const user = userEvent.setup();
    let acknowledge: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            acknowledge = resolve;
          }),
      ),
    );
    render(<Board snapshot={attentionSnapshot()} />);
    await user.click(screen.getByRole("button", { name: "Needs you 1" }));
    await user.click(screen.getByRole("button", { name: new RegExp(option.name) }));
    expect(fetch).toHaveBeenCalledWith(
      "/api/stints/stint/permissions/request",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ optionId: option.optionId }),
      }),
    );
    for (const offered of attentionOptions)
      expect(screen.getByRole("button", { name: new RegExp(offered.name) })).toBeDisabled();
    expect(screen.queryByText("Answer sent.")).not.toBeInTheDocument();
    acknowledge(new Response("{}"));
    expect(await screen.findByText("Answer sent.")).toBeInTheDocument();
  },
);

test("failed answers stay visible with the server's reason and can be retried", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    (() => {
      let attempts = 0;
      return vi.fn(async (url: string) =>
        String(url).includes("close-stage")
          ? new Response("{}")
          : ++attempts === 1
            ? new Response(JSON.stringify({ reason: "The agent is unavailable" }), { status: 503 })
            : new Response("{}"),
      );
    })(),
  );
  render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  await user.click(screen.getByRole("button", { name: /Yes, proceed/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The agent is unavailable");
  expect(screen.getByRole("button", { name: /Yes, proceed/ })).toBeEnabled();
  expect(screen.queryByText("Answer sent.")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Yes, proceed/ }));
  expect(await screen.findByText("Answer sent.")).toBeInTheDocument();
});

test("forwarding errors remain visible even if a decision snapshot removes the item before HTTP completes", async () => {
  const user = userEvent.setup();
  let fail: (response: Response) => void = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          fail = resolve;
        }),
    ),
  );
  const { rerender } = render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  await user.click(screen.getByRole("button", { name: /Yes, proceed/ }));
  rerender(<Board snapshot={attentionSnapshot([])} />);
  fail(
    new Response(JSON.stringify({ reason: "Permission could not be forwarded" }), { status: 503 }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Permission could not be forwarded");
  expect(screen.getByText("Nothing needs you right now.")).toBeInTheDocument();
});

test.each([false, null])(
  "a profile with declineEndsTurn=%s does not claim declining ends the turn",
  async (declineEndsTurn) => {
    const user = userEvent.setup();
    const profile = {
      ...attentionProfile,
      capabilities: { ...attentionProfile.capabilities, declineEndsTurn },
    };
    render(<Board snapshot={attentionSnapshot(["request"], profile)} />);
    await user.click(screen.getByRole("button", { name: "Needs you 1" }));
    expect(screen.queryByText(/Declining ends/)).not.toBeInTheDocument();
  },
);

test("the queue spans all work items regardless of the board's milestone filter and can open a work item", async () => {
  const user = userEvent.setup();
  const snapshot = attentionSnapshot();
  snapshot.milestones = [{ id: "other", name: "Other", status: "planned", workItemSlugs: [] }];
  render(<Board snapshot={snapshot} />);
  const milestone = screen.getByRole("combobox", { name: "Milestone" });
  milestone.focus();
  await user.keyboard("{Enter}{End}{Enter}");
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  await user.click(screen.getByRole("button", { name: "First work item · first" }));
  expect(screen.getByRole("main", { name: "First work item" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: /Needs you/ })).not.toBeInTheDocument();
});

test("notification permission is requested only after opt-in; only new stable ids notify and opt-out persists", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const user = userEvent.setup();
  const requestPermission = vi.fn().mockResolvedValue("granted");
  const notify = vi.fn(function (this: unknown) {});
  vi.stubGlobal(
    "Notification",
    Object.assign(notify, { permission: "granted", requestPermission }),
  );
  const { rerender, unmount } = render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  expect(requestPermission).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Enable browser notifications" }));
  expect(requestPermission).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("stintwork.attention-notifications")).toBe("enabled");
  rerender(<Board snapshot={attentionSnapshot(["request", "second"])} />);
  expect(notify).toHaveBeenCalledWith("Project · Needs you", {
    body: "First work item · Check project second",
    tag: JSON.stringify(["first", 'permission:["stint","second"]']),
  });
  rerender(<Board snapshot={attentionSnapshot(["second", "request"])} />);
  expect(notify).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Disable browser notifications" }));
  rerender(<Board snapshot={attentionSnapshot(["request", "second", "third"])} />);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("stintwork.attention-notifications")).toBe("disabled");
  unmount();
});

test("denied and unsupported browser notifications leave the queue usable without automatically prompting", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("Notification", {
    permission: "denied",
    requestPermission: vi.fn().mockResolvedValue("denied"),
  });
  const { unmount } = render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  await user.click(screen.getByRole("button", { name: "Enable browser notifications" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Browser notifications were not enabled",
  );
  expect(screen.getByRole("button", { name: /Yes, proceed/ })).toBeEnabled();
  unmount();
  vi.stubGlobal("Notification", undefined);
  render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  expect(screen.getByRole("button", { name: "Enable browser notifications" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.getByText("Browser notifications are not supported here.")).toBeInTheDocument();
});

test("saved opt-in survives remount without asking again or notifying for the rebuilt queue", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const user = userEvent.setup();
  localStorage.setItem("stintwork.attention-notifications", "enabled");
  const notify = vi.fn(function (this: unknown) {});
  const requestPermission = vi.fn();
  vi.stubGlobal(
    "Notification",
    Object.assign(notify, { permission: "granted", requestPermission }),
  );
  const { rerender } = render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  expect(screen.getByRole("button", { name: "Disable browser notifications" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(notify).not.toHaveBeenCalled();
  expect(requestPermission).not.toHaveBeenCalled();
  rerender(<Board snapshot={attentionSnapshot(["request", "new"])} />);
  expect(notify).toHaveBeenCalledTimes(1);
});

describe("Chinese Needs-you queue", () => {
  beforeEach(() => {
    localStorage.setItem(languageStorageKey, "zh-CN");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en"]);
  });

  function chineseBoard(snapshot = attentionSnapshot()) {
    return (
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>
    );
  }

  function allKindsSnapshot() {
    const snapshot = mixedAttentionSnapshot(loginAttentionProfile);
    snapshot.workItems[1].stints[0].checkpointWarnings = [
      {
        path: "/worktree/.env.中文",
        reasons: ["likely-secret", "large-file"],
        excluded: true,
      },
      {
        path: "/worktree/dist/中文.js",
        reasons: ["generated-directory"],
        excluded: false,
        committed: true,
        commits: ["a".repeat(40)],
      },
    ];
    snapshot.attentionItems = deriveAttentionItems(snapshot);
    return snapshot;
  }

  test("every known kind has Chinese copy while commands, paths and agent content stay verbatim", async () => {
    const snapshot = allKindsSnapshot();
    render(chineseBoard(snapshot));
    await userEvent.setup().click(screen.getByRole("button", { name: "待你处理 5" }));
    const queue = within(screen.getByRole("dialog", { name: "待你处理 5" }));
    for (const name of [
      "权限请求：Check project request",
      "未解决的交接",
      "实现阶段已就绪，等待批准",
      "Test Agent 需要登录",
      "分支中已提交风险文件",
    ])
      expect(queue.getByRole("heading", { name })).toBeInTheDocument();
    expect(queue.getByRole("button", { name: "关闭待你处理" })).toHaveFocus();
    expect(queue.getByRole("button", { name: "First work item · first" })).toBeInTheDocument();
    expect(
      within(queue.getByRole("article", { name: "权限请求：Check project request" })).getByText(
        /工单 01 · Stint/,
      ),
    ).toHaveTextContent("stint");
    expect(queue.getAllByText(/^已等待/).length).toBeGreaterThan(0);
    expect(queue.getByText(/pnpm test --filter/, { selector: "pre" }).textContent).toBe(
      "pnpm test --filter /full/path/to/project\n/full/path/to/file.ts",
    );
    for (const option of attentionOptions) expect(queue.getByText(option.name)).toBeInTheDocument();
    for (const name of ["允许一次", "始终允许", "拒绝"])
      expect(queue.getByRole("button", { name: new RegExp(`^${name}`) })).toBeEnabled();
    expect(queue.getByText("拒绝将结束 Agent 的本轮工作。")).toBeInTheDocument();
    expect(
      within(queue.getByRole("article", { name: "未解决的交接" })).getByText("Which format?"),
    ).toBeInTheDocument();
    expect(queue.getByRole("textbox", { name: "开发者备注" })).toBeInTheDocument();
    expect(queue.getByRole("button", { name: "保存开发者备注" })).toBeDisabled();
    expect(queue.getByRole("button", { name: "忽略" })).toBeEnabled();
    expect(queue.getByText("请运行 test-agent login 登录。")).toBeInTheDocument();
    expect(queue.getByText("test-agent login", { selector: "code" })).toBeInTheDocument();
    const checkpoint = within(queue.getByRole("article", { name: "分支中已提交风险文件" }));
    const warnings = within(checkpoint.getByRole("region", { name: "检查点警告" }));
    for (const path of ["/worktree/.env.中文", "/worktree/dist/中文.js"])
      expect(warnings.getByText(path, { selector: "code" })).toBeInTheDocument();
    expect(warnings.getByText("疑似敏感信息")).toBeInTheDocument();
    expect(warnings.getByText("大于 1 MiB")).toBeInTheDocument();
    expect(warnings.getByText(/生成的目录/)).toBeInTheDocument();
    expect(warnings.getByText("已从检查点排除，尚未提交。")).toBeInTheDocument();
    expect(
      warnings.getByText("已提交到分支，请在后续提交中移除，或在审查中接受。"),
    ).toBeInTheDocument();
  });

  test("permission JSON disclosure translates without changing its command, paths or raw JSON", async () => {
    const snapshot = attentionSnapshot();
    const item = snapshot.attentionItems[0];
    item.title = "Permission requested";
    item.details = JSON.stringify({
      rawInput: { command: ["wc", "中文.txt"], cwd: "/worktree" },
      locations: [{ path: "/worktree/中文.txt" }],
    });
    render(chineseBoard(snapshot));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "待你处理 1" }));
    expect(screen.getByRole("heading", { name: "权限请求" })).toBeInTheDocument();
    expect(screen.getByText("wc 中文.txt", { selector: "pre" })).toBeInTheDocument();
    for (const path of ["/worktree", "/worktree/中文.txt"])
      expect(screen.getByText(path, { selector: "code" })).toBeInTheDocument();
    const disclosure = screen.getByText("完整权限 JSON").closest("details");
    expect(disclosure).not.toHaveAttribute("open");
    await user.click(screen.getByText("完整权限 JSON"));
    expect(disclosure).toHaveAttribute("open");
    expect(within(disclosure as HTMLElement).getByText(item.details)).toBeInTheDocument();
  });

  test("customised workflow stage names and unknown attention titles stay verbatim", async () => {
    const snapshot = mixedAttentionSnapshot();
    snapshot.workflows.feature = structuredClone(snapshot.workflows.feature);
    const stage = snapshot.workflows.feature.stages.find(({ id }) => id === "implement");
    if (!stage) throw new Error("Expected an implement stage.");
    stage.name = "Team approval 自定义";
    snapshot.attentionItems = deriveAttentionItems(snapshot);
    snapshot.attentionItems.push({
      ...snapshot.attentionItems[0],
      kind: "future-kind",
      id: "future-item",
      title: "Future core title 原文",
      details: "Future core details 原文",
    } as unknown as AttentionItem);
    render(chineseBoard(snapshot));
    await userEvent.setup().click(screen.getByRole("button", { name: "待你处理 4" }));
    expect(
      screen.getByRole("heading", { name: "Team approval 自定义阶段已就绪，等待批准" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Future core title 原文" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Future core title 原文" })).toBeInTheDocument();
  });

  test("excluded checkpoint warnings and unrecorded readiness times are Chinese", async () => {
    const snapshot = allKindsSnapshot();
    const item = snapshot.attentionItems.find(({ kind }) => kind === "checkpoint-warning");
    if (item?.kind !== "checkpoint-warning") throw new Error("Expected a checkpoint warning.");
    item.warnings = item.warnings.filter(({ excluded }) => excluded);
    item.raisedAt = "1970-01-01T00:00:00.000Z";
    render(chineseBoard(snapshot));
    await userEvent.setup().click(screen.getByRole("button", { name: "待你处理 5" }));
    const article = within(screen.getByRole("article", { name: "已从检查点排除风险文件" }));
    expect(article.getByText("未记录就绪时间")).toBeInTheDocument();
    expect(article.getByText("已从检查点排除，尚未提交。")).toBeInTheDocument();
  });

  test("agent login reasons stay verbatim and refresh failure is Chinese", async () => {
    const snapshot = mixedAttentionSnapshot({
      ...loginAttentionProfile,
      availability: {
        available: false,
        kind: "login-required",
        checkedAt: "2026-10-09T11:30:00Z",
        reason: { text: "Agent login reason 原文" },
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    render(chineseBoard(snapshot));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "待你处理 4" }));
    expect(screen.queryByText("Agent login reason 原文")).not.toBeInTheDocument();
    expect(screen.getByText("请运行 test-agent login 登录。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "刷新 Agent 可用状态" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法刷新 Agent 可用状态，请重试。");
  });

  test.each(attentionOptions)(
    "Chinese permission choices forward the original $optionId",
    async (option) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
      render(chineseBoard());
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "待你处理 1" }));
      await user.click(screen.getByRole("button", { name: new RegExp(option.name) }));
      expect(await screen.findByText("答复已发送。")).toBeInTheDocument();
      expect(fetch).toHaveBeenCalledWith(
        "/api/stints/stint/permissions/request",
        expect.objectContaining({ body: JSON.stringify({ optionId: option.optionId }) }),
      );
    },
  );

  test("Chinese developer notes submit verbatim and confirmation translates", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    render(chineseBoard(mixedAttentionSnapshot()));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "待你处理 3" }));
    await user.type(screen.getByRole("textbox", { name: "开发者备注" }), "  Keep /path 原文  ");
    await user.click(screen.getByRole("button", { name: "保存开发者备注" }));
    expect(await screen.findByText("已答复交接。")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      "/api/stints/finished-stint/handoff-answer",
      expect.objectContaining({ body: JSON.stringify({ note: "  Keep /path 原文  " }) }),
    );
  });

  test("notifications translate every known kind and fall back for an unknown kind", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    localStorage.setItem("stintwork.attention-notifications", "enabled");
    const notify = vi.fn(function (this: unknown) {});
    vi.stubGlobal("Notification", Object.assign(notify, { permission: "granted" }));
    const originalTitle = document.title;
    const snapshot = allKindsSnapshot();
    const { rerender, unmount } = render(chineseBoard(snapshot));
    expect(document.title).toBe("权限请求需要你处理 · （5 个待处理事项）Project · Stintwork");
    expect(notify).not.toHaveBeenCalled();
    const next = {
      ...snapshot,
      attentionItems: snapshot.attentionItems.map((item) => ({ ...item, id: `${item.id}:new` })),
    };
    rerender(chineseBoard(next));
    for (const body of [
      "First work item · 权限请求：Check project request",
      "Second work item · 未解决的交接",
      "Second work item · 实现阶段已就绪，等待批准",
      "Project · custom-agent 需要登录",
      "Second work item · 分支中已提交风险文件",
    ])
      expect(notify).toHaveBeenCalledWith("Project · 待你处理", expect.objectContaining({ body }));
    expect(notify).toHaveBeenCalledTimes(5);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "设置" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "English" }));
    expect(document.title).toBe(
      "Permission requests need your attention · (5) Project · Stintwork",
    );
    expect(notify).toHaveBeenCalledTimes(5);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "简体中文" }));
    next.attentionItems = [
      {
        ...snapshot.attentionItems[0],
        id: "future",
        kind: "future-kind",
        title: "Future core title 原文",
      } as unknown as AttentionItem,
    ];
    rerender(chineseBoard(next));
    expect(notify).toHaveBeenLastCalledWith("Project · 待你处理", {
      body: "First work item · Future core title 原文",
      tag: JSON.stringify(["first", "future"]),
    });
    unmount();
    expect(document.title).toBe(originalTitle);
  });

  test("language context changes keep the queue and developer note open", async () => {
    function LanguageDriver() {
      const { setLanguage } = useLanguage();
      return (
        <select
          aria-label="Test language"
          onChange={(event) => setLanguage(event.target.value === "en" ? "en" : "zh-CN")}
        >
          <option value="zh-CN">Chinese</option>
          <option value="en">English</option>
        </select>
      );
    }
    render(
      <LanguageProvider>
        <LanguageDriver />
        <Board snapshot={mixedAttentionSnapshot()} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "待你处理 3" }));
    await user.type(screen.getByRole("textbox", { name: "开发者备注" }), "Developer draft 原文");
    fireEvent.change(screen.getByRole("combobox", { name: "Test language", hidden: true }), {
      target: { value: "en" },
    });
    expect(screen.getByRole("dialog", { name: "Needs you 3" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Developer note" })).toHaveValue(
      "Developer draft 原文",
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Test language", hidden: true }), {
      target: { value: "zh-CN" },
    });
    expect(screen.getByRole("textbox", { name: "开发者备注" })).toHaveValue("Developer draft 原文");
  });

  test("empty state and unsupported notification controls translate", async () => {
    vi.stubGlobal("Notification", undefined);
    render(chineseBoard(attentionSnapshot([])));
    await userEvent.setup().click(screen.getByRole("button", { name: "待你处理 0" }));
    expect(
      within(screen.getByRole("dialog", { name: "待你处理 0" })).getByRole("status"),
    ).toHaveTextContent("目前没有待你处理的事项。");
    expect(screen.getByRole("button", { name: "启用浏览器通知" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByText("此处不支持浏览器通知。")).toBeInTheDocument();
    expect(document.title).toBe("Project · Stintwork");
  });
});

test.each(["en", "zh-CN"] as const)(
  "stale approval can be reopened and reports refusals (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    const snapshot = attentionSnapshot([]);
    const item = snapshot.workItems[0];
    item.stage = "tickets";
    item.column = "tickets";
    item.stages.spec = {
      approved: {
        by: "Developer",
        at: "2026-10-29T12:00:00Z",
        commit: "abc",
        state: "stale",
        stateReason: "head-changed",
      },
    };
    snapshot.attentionItems = deriveAttentionItems(snapshot).filter(
      ({ kind }) => kind === "approval-stale",
    );
    let resolve!: (response: Response) => void;
    let calls = 0;
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes("/close-stage")) return Promise.resolve(new Response("{}"));
      if (++calls === 1)
        return new Promise<Response>((done) => {
          resolve = done;
        });
      return Promise.resolve(
        new Response(JSON.stringify({ reason: "Refused to reopen" }), { status: 409 }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: `${t.topBar.needsYou} 1` }));
    const sheet = within(screen.getByRole("dialog"));
    const stage = language === "en" ? "Spec" : "规格";
    expect(
      sheet.getByRole("heading", { name: t.needsYou.staleApprovalTitle(stage) }),
    ).toBeVisible();
    expect(sheet.getByText(t.needsYou.staleApprovalDetails(stage))).toBeVisible();
    const button = sheet.getByRole("button", { name: t.needsYou.reopenStage(stage) });
    await user.click(button);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/gates/spec/reopen")),
    ).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/work-items/first/gates/spec/reopen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(button).toBeDisabled();
    resolve(new Response("{}"));
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await sheet.findByRole("alert")).toHaveTextContent("Refused to reopen");
    expect(button).toBeEnabled();
  },
);

test("Chinese notifications translate the stage for gate-ready and stale approvals", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  localStorage.setItem("stintwork.attention-notifications", "enabled");
  const notify = vi.fn(function (this: unknown) {});
  vi.stubGlobal("Notification", Object.assign(notify, { permission: "granted" }));
  const snapshot = attentionSnapshot([]);
  const workItem = snapshot.workItems[0];
  workItem.stage = "tickets";
  workItem.column = "tickets";
  workItem.stages.spec = {
    approved: {
      by: "Developer",
      at: "2026-10-29T12:00:00Z",
      commit: "abc",
      state: "stale",
      stateReason: "head-changed",
    },
  };
  const stale = deriveAttentionItems(snapshot).find((item) => item.kind === "approval-stale");
  if (!stale) throw new Error("Expected stale approval");
  const { rerender } = render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  const gate: AttentionItem = {
    ...stale,
    kind: "gate-ready",
    id: "gate-ready:spec",
    title: "Spec ready to approve",
  };
  rerender(
    <LanguageProvider>
      <Board snapshot={{ ...snapshot, attentionItems: [gate, stale] }} />
    </LanguageProvider>,
  );
  expect(notify).toHaveBeenCalledWith(
    "Project · 待你处理",
    expect.objectContaining({
      body: `First work item · ${zhCN.needsYou.stageReady("规格")}`,
      tag: JSON.stringify(["first", gate.id]),
    }),
  );
  expect(notify).toHaveBeenCalledWith(
    "Project · 待你处理",
    expect.objectContaining({
      body: `First work item · ${zhCN.needsYou.staleApprovalTitle("规格")}`,
      tag: JSON.stringify(["first", stale.id]),
    }),
  );
  rerender(
    <LanguageProvider>
      <Board snapshot={{ ...snapshot, attentionItems: [] }} />
    </LanguageProvider>,
  );
  workItem.stages.spec = {
    approved: {
      by: "Developer",
      at: "2026-10-29T12:01:00Z",
      commit: "def",
      state: "stale",
      stateReason: "head-changed",
    },
  };
  const later = deriveAttentionItems(snapshot).find((item) => item.kind === "approval-stale");
  if (!later) throw new Error("Expected later stale approval");
  rerender(
    <LanguageProvider>
      <Board snapshot={{ ...snapshot, attentionItems: [later] }} />
    </LanguageProvider>,
  );
  expect(notify).toHaveBeenCalledTimes(3);
  expect(notify).toHaveBeenLastCalledWith(
    "Project · 待你处理",
    expect.objectContaining({
      body: `First work item · ${zhCN.needsYou.staleApprovalTitle("规格")}`,
      tag: JSON.stringify(["first", later.id]),
    }),
  );
});

test.each(["en", "zh-CN"] as const)(
  "pending permissions remain visible on board and drawer (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    const snapshot = attentionSnapshot();
    const user = userEvent.setup();
    const view = render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    expect(screen.getByRole("button", { name: t.needsYou.pendingPermissions })).toBeVisible();
    expect(document.title).toContain(t.needsYou.pendingPermissions);
    await user.click(screen.getByRole("button", { name: /First work item/ }));
    expect(
      within(screen.getByRole("main", { name: "First work item" })).queryByRole("button", {
        name: t.needsYou.pendingPermissions,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: t.needsYou.pendingPermissions }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(`^${t.topBar.needsYou}`) })).toBeVisible();
    view.rerender(
      <LanguageProvider>
        <Board snapshot={{ ...snapshot, attentionItems: [] }} />
      </LanguageProvider>,
    );
    expect(screen.queryByText(t.needsYou.pendingPermissions)).not.toBeInTheDocument();
    expect(document.title).not.toContain(t.needsYou.pendingPermissions);
  },
);

function sevenKinds() {
  const snapshot = mixedAttentionSnapshot(loginAttentionProfile);
  const permission = snapshot.attentionItems.find((item) => item.kind === "permission");
  if (!permission) throw new Error("Expected permission");
  const base = { ...permission, raisedAt: "2026-10-09T10:15:00Z" };
  snapshot.attentionItems.push(
    {
      ...base,
      kind: "memory-proposal",
      id: "memory",
      path: "AGENTS.md",
      diff: "diff",
      baseCommit: "base",
      checkpointCommit: "commit",
    },
    { ...base, kind: "checkpoint-warning", id: "checkpoint", warnings: [] },
    {
      ...base,
      kind: "approval-stale",
      id: "stale",
      agent: null,
      ticket: null,
      stintId: null,
      stage: "tickets",
      title: "Tickets approval is stale",
    },
  );
  return snapshot;
}

test("sorts kinds by priority and oldest first without mutating input", () => {
  const items = sevenKinds().attentionItems;
  const permission = items.find((item) => item.kind === "permission");
  if (!permission) throw new Error("Expected permission");
  const shuffled = [
    ...items.reverse(),
    { ...permission, id: "older", raisedAt: "2000-01-01T00:00:00Z" },
  ];
  const before = [...shuffled];
  expect(sortAttentionItems(shuffled).map((item) => item.kind)).toEqual([
    "permission",
    "permission",
    "memory-proposal",
    "gate-ready",
    "login-required",
    "handoff-unresolved",
    "checkpoint-warning",
    "approval-stale",
  ]);
  expect(sortAttentionItems(shuffled)[0].id).toBe("older");
  expect(shuffled).toEqual(before);
});

test.each(["en", "zh-CN"] as const)(
  "all seven kinds share title, metadata, icon and work item placement (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const snapshot = sevenKinds();
    const now = Date.parse("2026-10-09T10:15:00Z") + 49065 * 60_000;
    vi.spyOn(Date, "now").mockReturnValue(now);
    const permission = snapshot.attentionItems.find((item) => item.kind === "permission");
    if (!permission) throw new Error("Expected permission");
    permission.raisedAt = "2026-10-09T10:15:00Z";
    render(
      <LanguageProvider>
        <Board snapshot={snapshot} />
      </LanguageProvider>,
    );
    const t = language === "en" ? en : zhCN;
    await userEvent.setup().click(screen.getByRole("button", { name: `${t.topBar.needsYou} 7` }));
    const articles = within(screen.getByRole("dialog"))
      .getAllByRole("article")
      .filter((article) => article.classList.contains("attention-item"));
    expect(articles).toHaveLength(7);
    const sorted = sortAttentionItems(snapshot.attentionItems);
    const icons = [
      "shield",
      "brain",
      "shield",
      "key-round",
      "message-circle-question",
      "triangle-alert",
      "history",
    ];
    for (const [index, article] of articles.entries()) {
      expect(article.querySelectorAll(":scope > span > .size-9")).toHaveLength(1);
      expect(
        article.querySelector(`:scope > span > .size-9 > .lucide-${icons[index]}`),
      ).toBeInTheDocument();
      const item = sorted[index];
      if (item.agent) expect(article.textContent?.match(/Test Agent/g)).toHaveLength(1);
      if (item.stintId)
        expect(
          [...article.querySelectorAll("code")].filter((code) => code.textContent === item.stintId),
        ).toHaveLength(1);
      expect(article.querySelectorAll(":scope > h3")).toHaveLength(1);
      expect(article.querySelectorAll(":scope > [data-queue-metadata]")).toHaveLength(1);
      const link = article.querySelector(":scope > .attention-work-item");
      expect(Boolean(link)).toBe(item.kind !== "login-required");
      if (link) expect(link.previousElementSibling).toHaveAttribute("data-queue-metadata");
      const metadata = article.querySelector("[data-queue-metadata]");
      expect(metadata).toBeInTheDocument();
      if (index === 0) {
        expect(article.textContent?.match(/Test Agent/g)).toHaveLength(1);
        expect(article.textContent?.match(/stint/g)).toHaveLength(1);
        expect(metadata).toHaveTextContent(language === "en" ? "Waiting 34 days" : "已等待 34 天");
        expect(metadata).toHaveTextContent("Stint");
        expect(article).not.toHaveTextContent("工作段");
        expect(
          within(article).queryByText(t.review.visualRefresh07.permission, { exact: true }),
        ).not.toBeInTheDocument();
      }
    }
    if (language === "zh-CN") {
      expect(
        within(articles[1]).getByRole("heading", { name: "记忆提案：AGENTS.md" }),
      ).toBeInTheDocument();
      expect(articles[3]).not.toHaveTextContent("Sign in with");
    }
    expect(
      within(articles[6]).getByRole("button", {
        name: language === "en" ? "Reopen the Tickets stage" : "重新开启「工单」阶段",
      }),
    ).toBeInTheDocument();
  },
);

test("StintStream omits repeated permission context", () => {
  const snapshot = attentionSnapshot();
  const stint = snapshot.workItems[0].activeStint;
  if (!stint) throw new Error("Expected active stint");
  render(<StintStream stint={stint} profile={attentionProfile} />);
  expect(
    screen.queryByText(en.review.visualRefresh07.permission, { exact: true }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/Agent: Test Agent · Stint:/)).not.toBeInTheDocument();
});

test("compact gate approves and opens the work item", async () => {
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
      ".scratch/first/spec.md": "# First work item",
      ".scratch/first/issues/01-first.md": "# First ticket\nStatus: resolved\nBlocked by: none",
    }),
    { name: "Test" },
  );
  const fetcher = vi.fn(async () => new Response('{"stage":"review"}'));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  const { rerender } = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  let article = within(screen.getByRole("article", { name: "Implement ready to approve" }));
  expect(article.getByText(/\d+ of \d+ conditions met/)).toBeInTheDocument();
  expect(article.queryByText("Last handoff")).not.toBeInTheDocument();
  expect(article.queryByText("Open warnings")).not.toBeInTheDocument();
  expect(article.getByRole("button", { name: "Approve Implement" })).toBeEnabled();
  await user.click(article.getByRole("button", { name: "Approve Implement" }));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/work-items/first/gates/implement/approve",
    expect.objectContaining({ method: "POST", body: "{}" }),
  );
  expect(await article.findByRole("status")).toHaveTextContent("Gate approved");
  snapshot.workItems[0].tickets[0].resolved = false;
  rerender(<Board snapshot={{ ...snapshot }} />);
  article = within(screen.getByRole("article", { name: "Implement ready to approve" }));
  expect(article.getByRole("button", { name: "Approve Implement" })).toBeDisabled();
  expect(article.getByText(/Every ticket must be resolved/)).toBeInTheDocument();
  await user.click(article.getByRole("button", { name: "Open gate" }));
  expect(screen.queryByRole("dialog", { name: "Needs you 1" })).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Close work item" })).toBeInTheDocument();
});

test("notification toggle is in the header with a tooltip and no footer", async () => {
  vi.stubGlobal(
    "Notification",
    Object.assign(vi.fn(), {
      permission: "default",
      requestPermission: vi.fn().mockResolvedValue("granted"),
    }),
  );
  const user = userEvent.setup();
  render(<Board snapshot={attentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 1" }));
  const queue = screen.getByRole("dialog", { name: "Needs you 1" });
  const button = within(queue).getByRole("button", { name: "Enable browser notifications" });
  expect(button.closest("header")).not.toBeNull();
  expect(button).toHaveAttribute("aria-pressed", "false");
  expect(queue.querySelector("footer")).toBeNull();
  await user.hover(button);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Enable browser notifications");
  await user.click(button);
  expect(button).toHaveAttribute("aria-pressed", "true");
});

test("permission failure is inline and a handoff success has one status without a toast", async () => {
  const { toast } = await import("sonner");
  const success = vi.spyOn(toast, "success");
  vi.stubGlobal(
    "fetch",
    (() => {
      let attempts = 0;
      return vi.fn(async (url: string) =>
        String(url).includes("close-stage")
          ? new Response("{}")
          : ++attempts === 1
            ? new Response('{"reason":"Denied"}', { status: 409 })
            : new Response("{}"),
      );
    })(),
  );
  const user = userEvent.setup();
  render(<Board snapshot={mixedAttentionSnapshot()} />);
  await user.click(screen.getByRole("button", { name: "Needs you 3" }));
  const queue = screen.getByRole("dialog", { name: "Needs you 3" });
  const permission = within(queue)
    .getAllByRole("article")
    .find((entry) => within(entry).queryByRole("button", { name: /Yes, proceed/ }));
  if (!permission) throw new Error("Missing permission");
  await user.click(within(permission).getByRole("button", { name: /Yes, proceed/ }));
  expect(await within(permission).findByRole("alert")).toHaveTextContent("Denied");
  expect(queue.querySelector("footer")).toBeNull();
  const handoff = within(queue)
    .getAllByRole("article")
    .find((entry) => within(entry).queryByRole("textbox", { name: "Developer note" }));
  if (!handoff) throw new Error("Missing handoff");
  await user.click(within(handoff).getByRole("button", { name: "Dismiss" }));
  expect(await within(handoff).findAllByRole("status")).toHaveLength(1);
  expect(success).not.toHaveBeenCalled();
});

test("Open gate closes the queue and opens the associated work item", async () => {
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  const { NeedsYouQueue } = await import("./NeedsYouQueue");
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
      ".scratch/first/spec.md": "# First work item",
      ".scratch/first/issues/01-first.md": "# First ticket\nStatus: resolved\nBlocked by: none",
    }),
    { name: "Test" },
  );
  const onClose = vi.fn();
  const onOpenItem = vi.fn();
  render(
    <NeedsYouQueue
      snapshot={snapshot}
      alerts={{
        enabled: false,
        supported: true,
        requesting: false,
        error: "",
        toggle: async () => {},
      }}
      openSlug={null}
      onClose={onClose}
      onOpenItem={onOpenItem}
    />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Open gate" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onOpenItem).toHaveBeenCalledWith("first");
  expect(new URLSearchParams(window.location.search).get("request")).toBe(
    snapshot.attentionItems[0].id,
  );
});

test("Needs you lists the question before the plan and opens the question", async () => {
  const snapshot = attentionSnapshot();
  const item = snapshot.workItems[0];
  const active = item.activeStint;
  if (!active) throw new Error("Missing active stint");
  active.events = active.events.map((event) =>
    event.type === "permission_request"
      ? {
          ...event,
          kind: "switch_mode",
          title: "Implement this plan?",
          details: JSON.stringify({ rawInput: { plan: "# Plan\nMake changes" } }),
          options: [
            { optionId: "implement_plan", name: "Implement", kind: "allow_once" },
            { optionId: "revise_plan", name: "Revise", kind: "reject_once" },
          ],
        }
      : event,
  );
  active.events.push({
    type: "question_request",
    requestId: "q",
    message: "Choose",
    questions: [
      {
        id: "answer",
        title: "Format",
        prompt: "Choose a format",
        options: [{ value: "short", label: "Short" }],
        multiSelect: false,
        allowOther: false,
        required: true,
      },
    ],
    schema: {
      type: "object",
      properties: { answer: { type: "string", enum: ["short"] } },
      required: ["answer"],
    },
  });
  snapshot.attentionItems = deriveAttentionItems(snapshot);
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: "Needs you 2" }));
  const queue = screen.getByRole("dialog", { name: "Needs you 2" });
  const articles = within(queue).getAllByRole("article");
  expect(articles[0]).toHaveAttribute("data-attention-kind", "question");
  expect(articles[1]).toHaveAttribute("data-attention-kind", "permission");
  await user.click(within(articles[0]).getByRole("button", { name: /First work item/ }));
  expect(await screen.findByText("Choose a format")).toBeVisible();
});

test("Needs you reads close progress from snapshots without requesting previews", async () => {
  const source = attentionSnapshot();
  const template = source.workItems[0];
  const workItems = Array.from({ length: 50 }, (_, index) => ({
    ...template,
    slug: `candidate-${index}`,
    activeStint: index === 1 ? { ...recoveryStint("resumed"), waiting: false } : null,
    stints: [],
    hasCloseStageProgress: index === 0,
  }));
  const snapshot = { ...source, workItems, attentionItems: [] };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  expect(
    within(screen.getByRole("dialog", { name: /Needs you/ })).getByText(/Approve and move to/),
  ).toBeVisible();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/close-stage"))).toHaveLength(
    0,
  );
  view.rerender(
    <Board
      snapshot={{
        ...snapshot,
        workItems: workItems.map((item) => ({
          ...item,
          activeStint: item.activeStint ? { ...item.activeStint, waiting: true } : null,
        })),
      }}
    />,
  );
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/close-stage"))).toHaveLength(
    0,
  );
});

test("Needs you lists an unfinished conflict merge", async () => {
  const snapshot = recoverySnapshot(recoveryStint("resumed"));
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = item.stints.map((stint) => ({ ...stint, status: "failed" as const }));
  item.stage = "review";
  item.column = "review";
  item.conflictMerge = { mainBranch: "main", mainCommit: "a".repeat(40), unresolved: ["code.txt"] };
  snapshot.attentionItems = [];
  render(<Board snapshot={snapshot} />);
  await userEvent.setup().click(screen.getByRole("button", { name: /Needs you/ }));
  expect(screen.getByRole("heading", { name: "Merge conflicts" })).toBeVisible();
});
