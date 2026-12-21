// SPDX-License-Identifier: Apache-2.0

import {
  applyStintLogEntry,
  builtInWorkflows,
  compileBrief,
  createMemoryRepoFiles,
  indexProject,
  type Stint,
  summarizeStint,
} from "@stintwork/core";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { codexProfile } from "../../agents/src/profiles";
import { LanguageProvider, languageStorageKey, useLanguage } from "./i18n/language";
import { choosePermission, openPermissionMenu } from "./model-picker-test-helper";
import { StintHistory } from "./StintHistory";
import { StintStream } from "./StintStream";
import { WorkItemDrawer } from "./WorkItemDrawer";

const files = createMemoryRepoFiles({
  "AGENTS.md": "Developer conventions 原文",
  ".scratch/example/spec.md": "# Repo title 原文\nSpec body café 中文",
  ".scratch/example/workflow.yaml": "workflow: feature\nstage: implement",
  ".scratch/example/issues/01-work.md":
    "# Ticket title 原文\nStatus: ready-for-agent\nBlocked by: none",
});
const item = indexProject(files, { name: "Project 中文" }).workItems[0];
const brief = compileBrief({
  files,
  workItem: item,
  stage: builtInWorkflows.feature.stages[3],
  ticket: item.tickets[0],
});
const running = applyStintLogEntry(null, {
  type: "started",
  at: "2026-10-09T10:00:00Z",
  stint: {
    id: "stint-中文",
    workItem: item.slug,
    stage: "implement",
    ticket: 1,
    agent: "codex",
    worktree: { path: "/worktree/中文", branch: "stintwork/example" },
    baseCommit: "base",
    brief,
  },
}) as Stint;
const finished = applyStintLogEntry(running, {
  type: "ended",
  at: "2026-10-09T10:01:00Z",
  status: "finished",
  checkpointCommit: "checkpoint-sha",
  handoff: {
    stint: running.id,
    agent: "codex",
    stoppedAt: "Handoff 原文 café",
    unresolved: "Unresolved 原文",
    nextStep: "Next 原文",
  },
}) as Stint;

beforeEach(() => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ agents: [codexProfile] }))),
  );
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.lang = "en";
});

test("Chinese drawer sections, stage agents and Stop keep repo content verbatim", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(
    <LanguageProvider>
      <WorkItemDrawer
        item={{ ...item, activeStint: running, stints: [summarizeStint(running)] }}
        onClose={onClose}
      />
    </LanguageProvider>,
  );
  const drawer = within(screen.getByRole("dialog", { name: "Repo title 原文" }));
  const sections = within(drawer.getByRole("tablist", { name: "工作项章节" }));
  expect(sections.getByRole("tab", { name: "规格" })).toBeVisible();
  expect(sections.getByRole("tab", { name: "工单" })).toBeVisible();
  expect(drawer.getByRole("list", { name: "功能工作流阶段" })).toHaveTextContent("实现");
  expect(await drawer.findByRole("combobox", { name: "实现 Agent" })).toHaveTextContent("Codex");
  await user.click(sections.getByRole("tab", { name: "工单" }));
  expect(drawer.getByText("01 · Ticket title 原文")).toBeInTheDocument();
  await user.click(sections.getByRole("tab", { name: "规格" }));
  expect(drawer.getByText("Spec body café 中文")).toBeInTheDocument();
  await user.click(sections.getByRole("tab", { name: "概览" }));
  expect(drawer.getByRole("button", { name: /^开始.* Stint$/ })).toBeDisabled();
  await user.click(drawer.getByRole("button", { name: "更多操作" }));
  await user.click(screen.getByRole("menuitem", { name: "结束 Stint，暂不批准" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "结束 Stint，暂不批准" }),
  );
  expect(fetch).toHaveBeenCalledWith("/api/stints/stint-%E4%B8%AD%E6%96%87/stop", {
    method: "POST",
  });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  await user.click(drawer.getByRole("button", { name: "关闭工作项" }));
  expect(onClose).toHaveBeenCalledOnce();
});

test("Chinese resume brief uses glossary permission names and preserves the prompt and handoff", async () => {
  const user = userEvent.setup();
  let changeLanguage: ReturnType<typeof useLanguage>["setLanguage"] = () => {};
  function LanguageChanges() {
    changeLanguage = useLanguage().setLanguage;
    return null;
  }
  const resumed = { ...brief, checkpointCommit: "checkpoint-sha", lastHandoff: finished.handoff };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url === "/api/agents" ? { agents: [codexProfile] } : resumed)),
    ),
  );
  render(
    <LanguageProvider>
      <LanguageChanges />
      <WorkItemDrawer item={{ ...item, stints: [summarizeStint(finished)] }} onClose={() => {}} />
    </LanguageProvider>,
  );
  await user.click(screen.getByRole("button", { name: /^开始.* Stint$/ }));
  const sheet = within(screen.getByRole("dialog", { name: "简报预览" }));
  await sheet.findByRole("heading", { name: "完整提示词" });
  await openPermissionMenu(user, sheet);
  for (const name of ["问询", "自由编辑", "自主"])
    expect(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  await choosePermission(user, sheet, "问询");
  const requests = vi.mocked(fetch).mock.calls.length;
  act(() => changeLanguage("en"));
  expect(screen.getByRole("dialog", { name: "Brief preview" })).toBeInTheDocument();
  expect(sheet.getByRole("button", { name: "Permission level" })).toHaveTextContent("Ask");
  act(() => changeLanguage("zh-CN"));
  expect(sheet.getByRole("button", { name: "权限级别" })).toHaveTextContent("问询");
  expect(fetch).toHaveBeenCalledTimes(requests);
  await choosePermission(user, sheet, "自由编辑");
  expect(sheet.getByText("Handoff 原文 café")).toBeInTheDocument();
  expect(sheet.getByText("checkpoint-sha")).toBeInTheDocument();
  expect(
    sheet.getByRole("heading", { name: "完整提示词" }).closest("section")?.querySelector("pre")
      ?.textContent,
  ).toBe(brief.prompt);
  await user.click(sheet.getByRole("button", { name: "复制提示词" }));
  expect(await navigator.clipboard.readText()).toBe(brief.prompt);
  await user.click(sheet.getByRole("button", { name: "开始" }));
  expect(fetch).toHaveBeenCalledWith(
    "/api/stints",
    expect.objectContaining({
      body: JSON.stringify({
        workItem: item.slug,
        ticket: 1,
        agent: "codex",
        permissionLevel: "edit-freely",
      }),
    }),
  );
  expect(screen.queryByRole("dialog", { name: "简报预览" })).not.toBeInTheDocument();
});

test("Chinese history formats dates with Intl and replays original non-ASCII output", async () => {
  const user = userEvent.setup();
  const recorded: Stint = {
    ...finished,
    events: [
      { type: "message", id: "message", text: "Agent output 原文 café 🚀" },
      { type: "thought", id: "thought", text: "Agent thought 原文" },
      {
        type: "plan",
        id: "plan",
        entries: [{ content: "Agent plan 原文", priority: "high", status: "completed" }],
      },
      {
        type: "tool_call",
        toolCallId: "tool",
        title: "printf 原文",
        kind: "execute",
        status: "completed",
        content: [
          { type: "text", text: "Tool output 原文 café" },
          { type: "diff", path: "/worktree/中文.ts", oldText: "Old 原文", newText: "New 原文" },
        ],
      },
      {
        type: "file_edit",
        toolCallId: "tool",
        path: "/worktree/中文.ts",
        oldText: "Old 原文",
        newText: "New 原文",
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ stint: recorded }))),
  );
  render(
    <LanguageProvider>
      <StintHistory stints={[summarizeStint(recorded)]} />
    </LanguageProvider>,
  );
  const history = screen.getByRole("list", { name: "Stint 历史" });
  const dates = history.querySelectorAll("time");
  const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
  expect(dates[0]).toHaveAttribute("datetime", recorded.startedAt);
  expect(dates[0]).toHaveAttribute("title", date.format(new Date(recorded.startedAt)));
  expect(dates[1]).toHaveAttribute("title", date.format(new Date(recorded.endedAt as string)));
  expect(history).toHaveTextContent("Codex · 工单 01 · 已结束");
  expect(within(history).getByRole("article", { name: "交接" })).toHaveTextContent(
    "Handoff 原文 café",
  );
  await user.click(screen.getByRole("button", { name: "打开 Stint stint-中文" }));
  const log = within(await screen.findByRole("log", { name: "Stint 消息" }));
  expect(log.getByText("Agent output 原文 café 🚀")).toBeInTheDocument();
  expect(log.getByText("Agent thought 原文")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Stint 计划" })).toHaveTextContent(
    "Agent plan 原文高优先级已完成",
  );
  expect(log.getByText("printf 原文")).toBeInTheDocument();
  await user.click(log.getByText("工具输出", { selector: "summary" }));
  expect(
    log.getByText("Tool output 原文 café", { exact: false, selector: "pre" }),
  ).toHaveTextContent("原文件内容： Old 原文 新文件内容： New 原文");
  expect(log.getByText("文件编辑")).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Stint" })).toHaveTextContent("Stint 已结束");
});

test.each(["finished", "stopped", "failed", "interrupted"] as const)(
  "Chinese stream labels a %s stint without translating its error",
  (status) => {
    render(
      <LanguageProvider>
        <StintStream stint={{ ...finished, status, error: "Agent error 原文" }} />
      </LanguageProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Agent error 原文");
    expect(screen.getByRole("status")).toHaveTextContent(
      {
        finished: "Stint 已结束",
        stopped: "Stint 已停止",
        failed: "Stint 失败",
        interrupted: "Stint 已中断",
      }[status],
    );
  },
);

test.each(["stream", "history"])(
  "Chinese %s labels known ACP kinds and preserves agent titles and unknown kinds",
  async (view) => {
    const user = userEvent.setup();
    const toolKinds = [
      ["read", "读取"],
      ["edit", "编辑"],
      ["delete", "删除"],
      ["move", "移动"],
      ["search", "搜索"],
      ["execute", "执行"],
      ["think", "思考"],
      ["fetch", "获取"],
      ["switch_mode", "切换模式"],
      ["other", "其他"],
      ["vendor_tool_kind", "vendor_tool_kind"],
      ["usage_update", "usage_update"],
      ["constructor", "constructor"],
      ["__proto__", "__proto__"],
    ];
    const updates = [
      ["available_commands_update", "可用命令更新"],
      ["config_option_update", "配置选项更新"],
      ["usage_update", "用量更新"],
      ["session_info_update", "会话信息更新"],
      ["current_mode_update", "当前模式更新"],
      ["vendor_session_update", "vendor_session_update"],
      ["execute", "execute"],
      ["constructor", "constructor"],
      ["__proto__", "__proto__"],
    ];
    const recorded: Stint = {
      ...finished,
      events: [
        ...toolKinds.map(([kind]) => ({
          type: "tool_call" as const,
          toolCallId: kind,
          title: `Write greet.test.js · ${kind}`,
          kind,
          status: "completed" as const,
        })),
        ...updates.map(([kind]) => ({
          type: "other" as const,
          kind,
          update: { sessionUpdate: kind, agentContent: "Agent payload 原文" },
        })),
        {
          type: "permission_request",
          requestId: "permission",
          toolCallId: "permission-tool",
          title: "Write greet.test.js",
          kind: "edit",
          options: [],
          automatic: false,
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ stint: recorded }))),
    );
    let changeLanguage: ReturnType<typeof useLanguage>["setLanguage"] = () => {};
    function LanguageDriver() {
      changeLanguage = useLanguage().setLanguage;
      return null;
    }
    render(
      <LanguageProvider>
        <LanguageDriver />
        {view === "stream" ? (
          <StintStream stint={recorded} />
        ) : (
          <StintHistory stints={[summarizeStint(recorded)]} />
        )}
      </LanguageProvider>,
    );
    if (view === "history")
      await user.click(screen.getByRole("button", { name: "打开 Stint stint-中文" }));
    const log = within(await screen.findByRole("log", { name: "Stint 消息" }));
    for (const [kind, label] of toolKinds) {
      expect(log.getByText(`Write greet.test.js · ${kind}`)).toBeInTheDocument();
      expect(log.getByText(`${label} ·`)).toHaveTextContent(`${label} · 已完成`);
    }
    for (const [, label] of updates)
      expect(log.getByText(label, { selector: "summary" })).toBeInTheDocument();
    const permission = log.getByRole("region", { name: "权限：Write greet.test.js" });
    expect(permission).toHaveTextContent("Write greet.test.js · 编辑");
    expect(log.getAllByText(/Agent payload 原文/, { selector: "pre" })).toHaveLength(
      updates.length,
    );
    act(() => changeLanguage("en"));
    for (const [kind] of toolKinds)
      expect(log.getByText(`${kind} ·`)).toHaveTextContent(`${kind} · completed`);
    for (const [kind, label] of updates)
      expect(
        log.getByText(label === kind ? kind : kind.replaceAll("_", " "), {
          selector: "summary",
        }),
      ).toBeInTheDocument();
    expect(permission).toHaveTextContent("Write greet.test.js · edit");
  },
);

test.each(["drawer", "gate"])(
  "Chinese %s uses shared ticket statuses without changing repo content or unknown statuses",
  async (view) => {
    const statuses = [
      ["resolved", "已解决"],
      ["ready-for-agent", "待 Agent 处理"],
      ["deferred", "已延期"],
      ["Team_status 原文", "其他状态"],
      ["constructor", "其他状态"],
      ["__proto__", "其他状态"],
    ];
    const withTickets = indexProject(
      createMemoryRepoFiles({
        ".scratch/example/spec.md": "# Repo title 原文",
        ".scratch/example/workflow.yaml": "workflow: feature\nstage: implement",
        ...Object.fromEntries(
          statuses.map(([status], index) => [
            `.scratch/example/issues/0${index + 1}-work.md`,
            `# Ticket ${index + 1} 原文\nStatus: ${status}\nBlocked by: none`,
          ]),
        ),
      }),
      { name: "Project 原文" },
    ).workItems[0];
    let changeLanguage: ReturnType<typeof useLanguage>["setLanguage"] = () => {};
    function LanguageDriver() {
      changeLanguage = useLanguage().setLanguage;
      return null;
    }
    render(
      <LanguageProvider>
        <LanguageDriver />
        <WorkItemDrawer item={withTickets} onClose={() => {}} />
      </LanguageProvider>,
    );
    if (view === "gate") expect(screen.getByRole("region", { name: "实现关卡" })).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "工单" }));
    const list = within(screen.getByRole("region", { name: "工单 6" }));
    for (const [index, [, label]] of statuses.entries()) {
      const number = index + 1;
      if (label === "其他状态")
        expect(list.getByTitle(statuses[index][0])).toHaveTextContent(label);
      else expect(list.getByText(label)).toBeInTheDocument();
      expect(list.getByText(`0${number} · Ticket ${number} 原文`)).toBeInTheDocument();
    }
    act(() => changeLanguage("en"));
    for (const [status] of statuses) {
      if (!["resolved", "ready-for-agent", "deferred"].includes(status)) {
        expect(list.getByTitle(status)).toHaveTextContent("Other status");
        continue;
      }
      expect(
        list.getByText(
          status === "resolved"
            ? "Resolved"
            : status === "ready-for-agent"
              ? "Ready for agent"
              : status === "deferred"
                ? "Deferred"
                : status,
        ),
      ).toBeInTheDocument();
    }
  },
);

test("Chinese gate approval keeps ticket titles, warning paths and warning messages verbatim", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ stage: "review" }))),
  );
  render(
    <LanguageProvider>
      <WorkItemDrawer
        item={{ ...item, tickets: item.tickets.map((ticket) => ({ ...ticket, resolved: true })) }}
        warnings={[{ path: ".scratch/example/spec.md", message: "Core warning 原文" }]}
        onClose={() => {}}
      />
    </LanguageProvider>,
  );
  const gate = within(screen.getByRole("region", { name: "实现关卡" }));
  expect(gate.getByText("Core warning 原文", { exact: false })).toHaveTextContent(
    ".scratch/example/spec.md",
  );
  await user.click(screen.getByRole("tab", { name: "工单" }));
  expect(screen.getByText("01 · Ticket title 原文")).toBeInTheDocument();
  expect(screen.getByText("已解决")).toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "概览" }));
  await user.click(screen.getByRole("button", { name: "批准实现" }));
  expect(await screen.findByText("关卡已批准。阶段推进至审查。")).toBeInTheDocument();
});

test("Chinese rail localizes chrome while custom workflow and stage names remain verbatim", async () => {
  const snapshot = indexProject(
    createMemoryRepoFiles({
      ".stintwork/workflows/team.yaml": JSON.stringify({
        id: "team",
        name: "Team workflow 自定义",
        defaultAgent: "codex",
        stages: [
          { id: "design", name: "Design 自定义", column: "spec", skill: "/design", gate: "manual" },
          { id: "ship", name: "Deliver 自定义", column: "ship", skill: null, gate: "merge" },
        ],
      }),
      ".scratch/custom/workflow.yaml": "workflow: team\nstage: design",
      ".scratch/custom/spec.md": "# Custom title 原文",
    }),
    { name: "Project 中文" },
  );
  render(
    <LanguageProvider>
      <WorkItemDrawer
        item={snapshot.workItems[0]}
        workflows={snapshot.workflows}
        onClose={() => {}}
      />
    </LanguageProvider>,
  );
  expect(screen.getByRole("list", { name: "Team workflow 自定义工作流阶段" })).toHaveTextContent(
    "Design 自定义",
  );
  expect(await screen.findByRole("combobox", { name: "Design 自定义 Agent" })).toHaveTextContent(
    "Codex",
  );
  expect(screen.getByRole("button", { name: "批准 Design 自定义" })).toBeInTheDocument();
});

test("switching language updates delivery, errors and copy feedback without resending or changing the exchange", async () => {
  const { Composer } = await import("./work-item/Composer");
  const { en } = await import("./i18n/en");
  const { zhCN } = await import("./i18n/zh-CN");
  const user = userEvent.setup();
  const stint: Stint = {
    ...running,
    waiting: true,
    events: [
      { type: "developer_message", id: "a", text: "Repeat 原文", delivery: "uncertain" },
      { type: "developer_message", id: "b", text: "Repeat 原文", delivery: "undelivered" },
      { type: "message", id: "answer", text: "## Where I stopped\nAnswer 原文" },
      { type: "developer_message", id: "c", text: "Later 原文", delivery: "queued" },
    ],
  };
  function Exchange() {
    const { setLanguage, t } = useLanguage();
    return (
      <>
        <button type="button" onClick={() => setLanguage("en")}>
          English
        </button>
        <StintStream stint={stint} conversation briefStage={t.workflows.feature.stages.implement} />
        <Composer stint={stint} agent="Codex" />
      </>
    );
  }
  const replies = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/replies")) {
        replies();
        return new Response(JSON.stringify({ code: "ended" }), { status: 409 });
      }
      return new Response("{}");
    }),
  );
  const view = render(
    <LanguageProvider>
      <Exchange />
    </LanguageProvider>,
  );
  await user.click(
    screen.getByRole("button", {
      name: zhCN.conversation.stageBrief(zhCN.workflows.feature.stages.implement),
    }),
  );
  await user.click(screen.getByRole("button", { name: zhCN.timeline.copyMessage }));
  await user.type(
    screen.getByRole("textbox", { name: zhCN.conversation.reply }),
    "Draft 原文{Enter}",
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(zhCN.conversation.replyEnded);
  for (const t of [zhCN, en]) {
    if (t === en) await user.click(screen.getByRole("button", { name: "English" }));
    expect(
      screen.getByRole("button", {
        name: t.conversation.stageBrief(t.workflows.feature.stages.implement),
      }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(view.container.querySelector("pre")?.textContent).toBe(brief.prompt);
    expect(screen.getByRole("alert")).toHaveTextContent(t.conversation.replyEnded);
    expect(screen.getByText(t.stints.copied)).toHaveAttribute("role", "status");
    expect(screen.getByText(t.conversation.deliveryUncertain)).toBeVisible();
    expect(screen.getByText(t.conversation.undelivered)).toBeVisible();
    expect(screen.getByText(t.conversation.queuedCount(1))).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Later 原文")).toBeVisible();
    expect(screen.getAllByText("Repeat 原文")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Where I stopped" })).toBeVisible();
    expect(screen.getByText("Answer 原文")).toBeVisible();
    expect(screen.getByRole("textbox", { name: t.conversation.reply })).toHaveValue("Draft 原文");
    expect(replies).toHaveBeenCalledTimes(1);
  }
  sessionStorage.removeItem(`stintwork.reply.${stint.id}`);
});
