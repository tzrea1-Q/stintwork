// SPDX-License-Identifier: Apache-2.0
import {
  createMemoryRepoFiles,
  foldStintLog,
  indexProject,
  type Stint,
  type StintEvent,
  type StintLogEvent,
} from "@stintwork/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { attentionProfile } from "./attention-test-fixtures";
import { Board } from "./Board";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { StintStream } from "./StintStream";
import { WorkItemCard } from "./WorkItemCard";
import { WorkItemDrawer } from "./WorkItemDrawer";
import { recoverySnapshot } from "./recovery-test-fixtures";

const request: Extract<StintLogEvent, { type: "permission_request" }> = {
  type: "permission_request",
  requestId: "request",
  toolCallId: "git",
  title: "git add",
  kind: "execute",
  automatic: false,
  options: [
    { optionId: "allow", name: "Yes, proceed", kind: "allow_once" },
    { optionId: "cancel", name: "No, and tell Codex what to do differently", kind: "reject_once" },
  ],
};
const item = indexProject(
  createMemoryRepoFiles({
    ".scratch/first/spec.md": "# First",
    ".scratch/first/issues/01-first.md":
      "# First ticket\nStatus: ready-for-agent\nBlocked by: none",
  }),
  { name: "Project" },
).workItems[0];
function stint(events: StintLogEvent[] = []): Stint {
  return foldStintLog([
    {
      type: "started",
      at: "2026-10-09T10:00:00Z",
      stint: {
        id: "stint",
        workItem: "first",
        stage: "implement",
        ticket: 1,
        agent: "codex",
        worktree: { path: "/worktree", branch: "stintwork/first" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
      },
    },
    ...events.map((event) => ({ type: "event" as const, at: "2026-10-09T10:00:01Z", event })),
  ]) as Stint;
}

function renderDock(active: Stint) {
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(
    <LanguageProvider>
      <Board snapshot={recoverySnapshot(active)} />
    </LanguageProvider>,
  );
  return {
    ...view,
    dock: within(screen.getByRole("region", { name: /Your attention|待处理事项/ })),
  };
}

test("conversation leaves status to the composer area", () => {
  const view = render(<StintStream stint={stint()} conversation />);
  expect(screen.queryByText("Streaming live · Agent is working")).toBeNull();
  expect(view.container.querySelector("[data-working-row]")).not.toBeNull();
});

test("developer messages preserve line breaks and name the speaker for screen readers", () => {
  render(
    <StintStream
      stint={stint([{ type: "developer_message", id: "reply", text: "One\nTwo" }])}
      conversation
    />,
  );
  const message = screen.getByText("You");
  expect(message).toHaveClass("sr-only");
  expect(message.nextElementSibling).toHaveTextContent("One Two");
  expect(message.nextElementSibling).toHaveClass("whitespace-pre-wrap");
  expect(message.parentElement).toHaveClass("ml-auto", "max-w-[80%]", "bg-muted");
});

test.each([
  ["en", "Withdrawn"],
  ["zh-CN", "已撤回"],
] as const)("withdrawn replies are labelled in %s", (language, label) => {
  localStorage.setItem(languageStorageKey, language);
  const view = render(
    <LanguageProvider>
      <StintStream
        stint={stint([
          { type: "developer_message", id: "reply", text: "Withdrawn text", delivery: "queued" },
          { type: "reply_delivery", id: "reply", delivery: "withdrawn" },
        ])}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText("Withdrawn text")).toBeVisible();
  expect(screen.getByText(label)).toBeVisible();
  view.unmount();
  localStorage.removeItem(languageStorageKey);
});

test("conversation uses its own type sizes for messages and the brief", async () => {
  const current = stint([
    { type: "message", id: "answer", text: "Answer with `inline code`" },
    { type: "developer_message", id: "reply", text: "Developer reply" },
  ]);
  const user = userEvent.setup();
  const view = render(<StintStream stint={{ ...current, waiting: true }} conversation />);
  const markdown = screen.getByText("inline code").closest(".markdown");
  expect(markdown).toHaveClass("text-base", "leading-relaxed", "[&_:not(pre)>code]:text-sm");
  expect(screen.getByText("Developer reply").parentElement).toHaveClass("text-base");
  const brief = screen.getByText("Show full brief").closest("details");
  expect(brief).toHaveClass("text-base");
  await user.click(screen.getByText("Show full brief"));
  expect(brief?.querySelector(".markdown")).toHaveClass("text-base", "leading-relaxed");
  view.rerender(<StintStream stint={{ ...current, waiting: true }} />);
  expect(screen.getByText("inline code").closest(".markdown")).toHaveClass("text-sm");
  expect(screen.getByText("Developer reply").parentElement).toHaveClass("text-sm");
});

test("Chinese stint replay translates authored diagnostics while old diagnostics remain verbatim", () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const recorded = stint();
  recorded.status = "failed";
  recorded.error = "Agent ended the stint with stop reason: max_tokens.";
  recorded.errorMessage = { code: "stint.stopReason", params: { reason: "max_tokens" } };
  const { rerender } = render(
    <LanguageProvider>
      <StintStream stint={recorded} replay />
    </LanguageProvider>,
  );
  expect(screen.getByRole("alert").textContent).toBe(
    "Agent 结束了此 Stint，停止原因：max_tokens。",
  );
  rerender(
    <LanguageProvider>
      <StintStream stint={{ ...recorded, errorMessage: undefined }} replay />
    </LanguageProvider>,
  );
  expect(screen.getByRole("alert").textContent).toBe(recorded.error);
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(languageStorageKey);
  window.history.replaceState(null, "", "/");
});

test.each([false, true])(
  "Chinese stream translates structured notes, not old logs or unknown codes (replay=%s)",
  (replay) => {
    localStorage.setItem(languageStorageKey, "zh-CN");
    const english =
      "Wrote workflow.yaml with the workflow, stage and Claude Code for this stage.\n";
    const current = stint(
      JSON.parse(
        JSON.stringify([
          {
            type: "message",
            id: "setup",
            text: english,
            message: { code: "stream.wroteWorkflow", params: { agent: "Claude Code" } },
          },
          { type: "message", id: "old", text: english },
          {
            type: "message",
            id: "future",
            text: "Future English note",
            message: { code: "stream.future" },
          },
          {
            type: "message",
            id: "invalid",
            text: "Malformed message stays English",
            message: { code: "stream.wroteWorkflow", params: { agent: 42 } },
          },
          { type: "thought", id: "thought", text: "Agent thought 原文" },
        ]),
      ),
    );
    render(
      <LanguageProvider>
        <StintStream stint={current} replay={replay} />
      </LanguageProvider>,
    );
    expect(
      screen.getByText("已写入 workflow.yaml，包含此阶段的工作流、阶段和 Claude Code。"),
    ).toBeInTheDocument();
    expect(screen.getByText(english.trim())).toBeInTheDocument();
    expect(screen.getByText("Future English note")).toBeInTheDocument();
    expect(screen.getByText("Malformed message stays English")).toBeInTheDocument();
    expect(screen.getByText("Agent thought 原文")).toBeInTheDocument();
  },
);

test("an automatic request awaiting its receipt does not ask the developer for an answer", () => {
  const current = stint([{ ...request, automatic: true }]);
  const { rerender } = render(<StintStream stint={current} />);
  expect(screen.getByText("Stintwork is answering automatically.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Allow/ })).not.toBeInTheDocument();
  expect(screen.queryByText("Waiting for your permission answer")).not.toBeInTheDocument();
  rerender(<StintStream stint={current} replay />);
  expect(screen.getByText("No automatic answer recorded.")).toBeInTheDocument();
});

test.each([false, true])(
  "tool output decodes Grok UTF-8 byte arrays in live/replay=%s",
  async (replay) => {
    const text = "Hello from Grok · 你好\n";
    const output = JSON.stringify({ output: [...new TextEncoder().encode(text)] });
    render(
      <StintStream
        stint={stint([
          {
            type: "tool_call",
            toolCallId: "grok",
            output,
            content: [{ type: "text", text: output }],
          },
        ])}
        replay={replay}
      />,
    );
    await userEvent.setup().click(screen.getByText("Tool output"));
    expect(screen.getAllByText("Hello from Grok · 你好", { selector: "pre" })).toHaveLength(2);
    expect(screen.queryByText(output)).not.toBeInTheDocument();
  },
);

test.each([false, true])(
  "permission details and automatic answers remain readable in live/replay=%s",
  async (replay) => {
    const details = JSON.stringify(
      {
        toolCallId: "command",
        rawInput: { name: "Bash", command: "printf 'hello' > greeting.txt", cwd: "/worktree" },
        locations: [{ path: "/worktree/greeting.txt" }],
      },
      null,
      2,
    );
    render(
      <StintStream
        stint={stint([
          { ...request, details },
          {
            type: "permission",
            requestId: request.requestId,
            toolCallId: request.toolCallId,
            title: request.title,
            kind: request.kind,
            automatic: true,
            decision: { outcome: "selected", optionId: "allow", kind: "allow_once" },
          },
        ])}
        replay={replay}
      />,
    );
    expect(
      screen.getByText("printf 'hello' > greeting.txt", { selector: "pre" }),
    ).toBeInTheDocument();
    expect(screen.getByText("/worktree", { selector: "code" })).toBeInTheDocument();
    expect(screen.getByText("/worktree/greeting.txt", { selector: "code" })).toBeInTheDocument();
    expect(screen.getByText("Automatic · Yes, proceed")).toBeInTheDocument();
    const disclosure = screen.getByText("Full permission JSON").closest("details");
    expect(disclosure).not.toHaveAttribute("open");
    await userEvent.setup().click(screen.getByText("Full permission JSON"));
    expect(disclosure).toHaveAttribute("open");
    expect(
      within(disclosure as HTMLElement).getByText(details, {
        selector: "pre",
        normalizer: (text) => text,
      }),
    ).toBeInTheDocument();
  },
);

test("the drawer renders plan progress, messages, thoughts, tool status, file paths and other events; output expands natively", async () => {
  const user = userEvent.setup();
  const events: StintLogEvent[] = [
    {
      type: "plan",
      id: "plan",
      entries: [
        { content: "Read ticket", priority: "high", status: "completed" },
        { content: "Edit file", priority: "medium", status: "in_progress" },
      ],
    },
    { type: "message_delta", id: "message", text: "**Working now**" },
    { type: "thought_delta", id: "thought", text: "Thinking about the change" },
    {
      type: "tool_call",
      toolCallId: "edit",
      title: "Write greeting",
      kind: "edit",
      status: "in_progress",
      locations: [{ path: "/worktree/hello.ts", line: 2 }],
    },
    {
      type: "tool_call_update",
      toolCallId: "edit",
      status: "completed",
      content: [
        { type: "text", text: "Long output\n".repeat(30) },
        { type: "diff", path: "/worktree/hello.ts", oldText: "old", newText: "new" },
      ],
    },
    { type: "file_edit", toolCallId: "edit", path: "/worktree/hello.ts" },
    { type: "other", kind: "usage_update", update: { used: 10 } },
  ];
  const { rerender } = render(
    <WorkItemDrawer item={{ ...item, activeStint: stint(events) }} onClose={() => {}} />,
  );
  const plan = screen.getByRole("region", { name: "Stint plan" });
  expect(plan).toHaveTextContent("1/2");
  expect(within(plan).getByText("completed")).toBeInTheDocument();
  const log = screen.getByRole("log", { name: "Stint messages" });
  expect(log).toHaveTextContent("Working now");
  expect(log).toHaveTextContent("Agent thought");
  expect(log).toHaveTextContent("Thinking about the change");
  expect(log).toHaveTextContent("edit · completed");
  expect(log).toHaveTextContent("/worktree/hello.ts:2");
  expect(log).toHaveTextContent("File edit");
  expect(log).toHaveTextContent("usage update");
  const output = screen.getByText("Tool output").closest("details");
  expect(output).not.toHaveAttribute("open");
  await user.click(screen.getByText("Tool output"));
  expect(output).toHaveAttribute("open");
  expect(within(output as HTMLElement).getByText(/Long output/)).toBeVisible();
  expect(output).toHaveTextContent("Previous file content: old");
  expect(output).toHaveTextContent("New file content: new");
  const latest = stint([
    ...events,
    {
      type: "plan",
      id: "plan",
      entries: [
        { content: "Read ticket", priority: "high", status: "completed" },
        { content: "Edit file", priority: "medium", status: "completed" },
      ],
    },
  ]);
  rerender(<WorkItemDrawer item={{ ...item, activeStint: latest }} onClose={() => {}} />);
  expect(screen.getByRole("region", { name: "Stint plan" })).toHaveTextContent("2/2");
  expect(screen.getAllByText("Write greeting")).toHaveLength(1);
  expect(screen.getByText("Tool output").closest("details")).toHaveAttribute("open");
  await user.click(screen.getByText("Tool output"));
  expect(output).not.toHaveAttribute("open");
});

test.each(["allow", "cancel"])(
  "permission %s uses the offered name and optionId, not a fabricated rejection",
  async (optionId) => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
    const { rerender } = render(
      <StintStream
        stint={stint([request])}
        profile={{ ...attentionProfile, id: "codex", displayName: "Codex" }}
      />,
    );
    expect(screen.getByText("Declining ends the agent’s turn.")).toBeInTheDocument();
    expect(screen.queryByText(/even when this drawer is closed/)).not.toBeInTheDocument();
    const option = request.options.find((entry) => entry.optionId === optionId);
    await user.click(
      screen.getByRole("button", {
        name: option?.name,
      }),
    );
    expect(fetch).toHaveBeenCalledWith("/api/stints/stint/permissions/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId }),
    });
    expect(await screen.findByRole("status", { name: "" })).toHaveTextContent(
      `Answered ${option?.name}`,
    );
    expect(screen.queryByRole("button", { name: option?.name })).not.toBeInTheDocument();
    rerender(
      <StintStream
        stint={stint([
          request,
          {
            type: "permission",
            requestId: request.requestId,
            toolCallId: "git",
            title: "git add",
            kind: "execute",
            automatic: false,
            decision: {
              outcome: "selected",
              optionId,
              kind: optionId === "allow" ? "allow_once" : "reject_once",
            },
          },
        ])}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(`Answered ${option?.name}`);
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test("a failed permission answer stays pending with the server reason and can be retried", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ reason: "This permission request is no longer pending." }), {
          status: 409,
        }),
      )
      .mockResolvedValueOnce(new Response("{}")),
  );
  render(<StintStream stint={stint([request])} />);
  await user.click(screen.getByRole("button", { name: /Yes, proceed/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("no longer pending");
  expect(screen.getByRole("button", { name: /Yes, proceed/ })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: /Yes, proceed/ }));
  expect(await screen.findByText("Answered")).toBeInTheDocument();
});

test("ended stints cannot offer stale permission actions", () => {
  render(<StintStream stint={{ ...stint([request]), status: "interrupted" }} />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText("Expired")).toBeInTheDocument();
});

test("the board card shows and removes the active stint indicator", () => {
  const { rerender } = render(
    <WorkItemCard item={{ ...item, activeStint: stint() }} onOpen={() => {}} />,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Stint running");
  rerender(<WorkItemCard item={item} onOpen={() => {}} />);
  expect(screen.queryByText("Stint running")).not.toBeInTheDocument();
});

test("a restored selection stays disabled through transport delivery and replay/ending never offers controls", () => {
  const bound = { ...request, attemptId: "new", binding: "live" as const };
  const selected: StintLogEvent = {
    type: "permission",
    requestId: "request",
    attemptId: "new",
    toolCallId: "git",
    title: request.title,
    kind: request.kind,
    automatic: false,
    decision: { outcome: "selected", optionId: "allow", kind: "allow_once" },
  };
  const current = stint([bound, selected]);
  const view = render(<StintStream stint={current} />);
  expect(screen.getByRole("button", { name: /Yes, proceed/ })).toBeDisabled();
  view.rerender(<StintStream stint={current} replay />);
  expect(screen.queryByRole("button", { name: /Yes, proceed/ })).not.toBeInTheDocument();
  view.rerender(<StintStream stint={{ ...current, status: "interrupted" }} />);
  expect(screen.queryByRole("button", { name: /Yes, proceed/ })).not.toBeInTheDocument();
  view.rerender(
    <StintStream
      stint={stint([
        bound,
        selected,
        { type: "permission_delivery", requestId: "request", attemptId: "new", outcome: "failed" },
      ])}
    />,
  );
  expect(screen.queryByRole("button", { name: /Yes, proceed/ })).not.toBeInTheDocument();
  expect(screen.getByText("Could not answer permission request.")).toHaveAttribute(
    "role",
    "status",
  );
});

test("only live messages are marked as arriving", () => {
  const history = stint([{ type: "message", id: "old", text: "History" }]);
  const { rerender, container } = render(
    <LanguageProvider>
      <StintStream stint={history} />
    </LanguageProvider>,
  );
  expect(container.querySelector("[data-arriving]")).toBeNull();
  const updated = stint([
    { type: "message", id: "old", text: "History" },
    { type: "message", id: "new", text: "Live message" },
  ]);
  rerender(
    <LanguageProvider>
      <StintStream stint={updated} />
    </LanguageProvider>,
  );
  expect(screen.getByText("Live message").closest("[data-arriving]")).toBeInTheDocument();
});

test("live permission omits duplicate stint context", () => {
  render(<StintStream stint={stint([request])} />);
  const permission = screen.getByRole("region", { name: /git add/ });
  expect(permission).toHaveTextContent("git add");
  expect(permission).not.toHaveTextContent("Stint: stint");
});

test("conversation groups steps in order, retaining late tool updates in their original group", async () => {
  const { deriveTimelineRows } = await import("./work-item/timeline/rows");
  const current = stint([
    { type: "message", id: "first", text: "First" },
    { type: "thought", id: "thought", text: "Thinking" },
    { type: "tool_call", toolCallId: "tool", title: "Run", status: "pending" },
    request,
    { type: "file_edit", toolCallId: "edit", path: "file.ts" },
    { type: "message", id: "last", text: "Last" },
    { type: "tool_call_update", toolCallId: "tool", status: "completed", output: "Done" },
  ]);
  const groups = deriveTimelineRows(current);
  expect(groups.map((group) => group.kind)).toEqual([
    "working",
    "message",
    "work-toggle",
    "message",
    "work-single",
    "message",
  ]);
  expect(groups[2]).toMatchObject({
    events: [{ type: "thought" }, { type: "tool_call", status: "completed", output: "Done" }],
  });
  expect(groups[4]).toMatchObject({ events: [{ type: "file_edit", path: "file.ts" }] });
  render(<StintStream stint={current} conversation />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Performed 1 action" }));
  expect(screen.getByText("Thinking")).toBeVisible();
  expect(screen.getByText("Waiting for approval")).toBeVisible();
  await userEvent.setup().click(screen.getByText("Run"));
  expect(screen.getByText(/completed/)).toBeVisible();
});

test("folded walkthrough work shows one visible tool directly and keeps nonempty thoughts grouped", async () => {
  const events: StintEvent[] = [
    { type: "thought", id: "empty-read", text: " \n " },
    {
      type: "tool_call",
      toolCallId: "read",
      kind: "read",
      locations: [{ path: "/worktree/a.md" }, { path: "/worktree/b.md" }],
    },
    {
      type: "question_request",
      requestId: "question",
      message: "Choose",
      questions: [],
      schema: {},
    },
    { type: "question_answer", requestId: "question", outcome: "accept", answers: {} },
    { type: "thought", id: "empty-command", text: "\n" },
    { type: "tool_call", toolCallId: "command", kind: "execute", command: "git diff --check" },
    { type: "message", id: "intermediate", text: "Next" },
    { type: "thought", id: "thought", text: "Planning document placement" },
    { type: "tool_call", toolCallId: "other-command", kind: "execute", command: "git status" },
    { type: "message", id: "answer", text: "Done" },
  ];
  const user = userEvent.setup();
  render(
    <StintStream
      stint={{
        ...stint(events),
        status: "finished",
        worktree: { path: "/worktree", branch: "branch" },
      }}
      conversation
      replay
    />,
  );
  await user.click(screen.getByRole("button", { name: "Worked" }));
  expect(screen.getByRole("button", { name: "Read a.md" })).toBeVisible();
  expect(screen.getByRole("button", { name: "git diff --check" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Read 1 file" })).toBeNull();
  const group = screen.getByRole("button", { name: "Ran 1 command" });
  await user.click(group);
  expect(screen.getByRole("button", { name: "Planning document placement" })).toBeVisible();
  expect(screen.getByRole("button", { name: "git status" })).toBeVisible();
});

test("a live single read with multiple locations stays one tool row", () => {
  const current = stint([
    { type: "thought", id: "empty", text: " \n" },
    {
      type: "tool_call",
      toolCallId: "read",
      kind: "read",
      locations: [{ path: "/worktree/a.md" }, { path: "/worktree/b.md" }],
    },
  ]);
  render(<StintStream stint={current} conversation />);
  expect(screen.getByRole("button", { name: "Read a.md" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Read 2 files" })).toBeNull();
});

test("an accepted plan is a collapsed record", async () => {
  const current = stint([
    { type: "message", id: "plan", text: "# Document plan\n\nWrite the specification." },
    {
      type: "permission_request",
      requestId: "plan",
      toolCallId: "plan-tool",
      title: "Implement this plan?",
      kind: "switch_mode",
      details: JSON.stringify({
        rawInput: { plan: "# Document plan\n\nWrite the specification." },
      }),
      automatic: false,
      options: [
        { optionId: "implement_plan", name: "Yes, implement this plan", kind: "allow_once" },
      ],
    },
    {
      type: "permission",
      requestId: "plan",
      toolCallId: "plan-tool",
      title: "Implement this plan?",
      kind: "switch_mode",
      automatic: false,
      decision: { outcome: "selected", optionId: "implement_plan", kind: "allow_once" },
    },
    { type: "message", id: "done", text: "Done" },
  ]);
  render(<StintStream stint={{ ...current, status: "finished" }} conversation replay />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Worked" }));
  const plan = screen.getByRole("button", { name: "Approved: start implementing as planned" });
  expect(plan).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Write the specification.")).toBeNull();
  await user.click(plan);
  expect(screen.getByText("Write the specification.")).toBeVisible();
  expect(screen.getByText("Implement this plan?")).not.toBeVisible();
  await user.click(screen.getByText("Agent's wording"));
  expect(screen.getByText("Implement this plan?")).toBeVisible();
});

test.each([
  ["en", "clarify", "Approved: write the documents as planned", "Agent's wording"],
  ["en", "implement", "Approved: start implementing as planned", "Agent's wording"],
  ["zh-CN", "clarify", "已批准：按计划写入文档", "智能体原文"],
  ["zh-CN", "implement", "已批准：按计划开始实施", "智能体原文"],
] as const)("answered plan wording in %s %s", async (language, stage, title, wording) => {
  localStorage.setItem(languageStorageKey, language);
  const events: StintLogEvent[] = [
    { type: "message", id: "plan", text: "Proposed plan" },
    {
      type: "permission_request",
      requestId: "plan",
      toolCallId: "plan",
      title: "Implement this plan?",
      kind: "switch_mode",
      details: JSON.stringify({ rawInput: { plan: "Proposed plan" } }),
      automatic: false,
      options: [{ optionId: "yes", name: "Yes, implement this plan", kind: "allow_once" }],
    },
    {
      type: "permission",
      requestId: "plan",
      toolCallId: "plan",
      title: "Implement this plan?",
      kind: "switch_mode",
      automatic: false,
      decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
    },
    { type: "message", id: "done", text: "Done" },
  ];
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <StintStream stint={{ ...stint(events), stage, status: "finished" }} conversation replay />
    </LanguageProvider>,
  );
  await user.click(
    screen.getByRole("button", { name: language === "en" ? "Worked" : "已完成工作" }),
  );
  await user.click(screen.getByRole("button", { name: title }));
  expect(screen.getByText("Implement this plan?")).not.toBeVisible();
  await user.click(screen.getByText(wording));
  expect(screen.getByText("Yes, implement this plan")).toBeVisible();
  localStorage.removeItem(languageStorageKey);
});

test("a developer message separates step groups and conversation state stays invisible", async () => {
  const { deriveTimelineRows } = await import("./work-item/timeline/rows");
  const before = { type: "thought" as const, id: "before", text: "Before reply" };
  const reply = { type: "developer_message" as const, id: "reply", text: "Developer reply" };
  const after = { type: "thought" as const, id: "after", text: "After reply" };
  const rows = deriveTimelineRows({
    status: "running",
    waiting: false,
    finishing: false,
    events: [
      before,
      { type: "conversation_state", state: "waiting" },
      reply,
      { type: "conversation_state", state: "working" },
      after,
    ],
  });
  expect(rows.map((row) => row.kind)).toEqual(["turn-fold", "message", "working", "work-live"]);
});

test("permission receipts do not split consecutive steps and plans stay visible", async () => {
  const { deriveTimelineRows } = await import("./work-item/timeline/rows");
  const current = stint([
    request,
    { type: "thought", id: "a", text: "A" },
    {
      type: "permission",
      requestId: "request",
      toolCallId: "git",
      title: null,
      kind: null,
      automatic: false,
      decision: { outcome: "selected", optionId: "allow", kind: "allow_once" },
    },
    { type: "thought", id: "b", text: "B" },
    {
      type: "plan",
      id: "plan",
      entries: [{ content: "Plan", priority: "medium", status: "in_progress" }],
    },
  ]);
  expect(deriveTimelineRows(current).map((row) => row.kind)).toEqual([
    "working",
    "message",
    "work-toggle",
    "message",
  ]);
  render(<StintStream stint={current} conversation replay />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Worked" }));
  await userEvent.setup().click(screen.getByText("Tasks 0/1 · Plan"));
  expect(screen.getByRole("region", { name: "Stint plan" })).toBeVisible();
  expect(screen.getByText(/git add · Allow once/)).toHaveAccessibleDescription("Yes, proceed");
  expect(screen.getByText(/git add · Allow once/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Allow/ })).not.toBeInTheDocument();
});

test("an open group stays open as a tool update arrives after the next message", async () => {
  const events: StintLogEvent[] = [
    { type: "tool_call", toolCallId: "command", title: "Command", status: "pending" },
    { type: "message", id: "next", text: "Next message" },
  ];
  const { rerender } = render(<StintStream stint={stint(events)} conversation />);
  await userEvent.setup().click(screen.getByText("Command"));
  const disclosure = screen.getByText("Command").closest("details");
  expect(disclosure).toHaveAttribute("open");
  rerender(
    <StintStream
      stint={stint([
        ...events,
        { type: "tool_call_update", toolCallId: "command", status: "completed" },
      ])}
      conversation
    />,
  );
  expect(screen.getByText("Command").closest("details")).toHaveAttribute("open");
  expect(screen.getByText(/completed/)).toBeVisible();
});

test.each(["en", "zh-CN"] as const)(
  "%s conversation permission is a read-only request and outcome",
  async (language) => {
    const { en } = await import("./i18n/en");
    const { zhCN } = await import("./i18n/zh-CN");
    const t = language === "en" ? en : zhCN;
    localStorage.setItem(languageStorageKey, language);
    const current = stint([request]);
    const view = render(
      <LanguageProvider>
        <StintStream stint={current} conversation />
      </LanguageProvider>,
    );
    expect(screen.getByText(t.conversation.waitingApproval)).toBeVisible();
    expect(screen.queryByRole("button", { name: t.conversation.approvalApprove })).toBeNull();
    const dockView = renderDock(current);
    expect(
      dockView.dock.getByRole("button", { name: t.conversation.approvalApprove }),
    ).toBeEnabled();
    dockView.unmount();
    const decision = {
      type: "permission" as const,
      requestId: request.requestId,
      toolCallId: "git",
      title: request.title,
      kind: request.kind,
      automatic: false,
      decision: { outcome: "selected" as const, optionId: "allow", kind: "allow_once" },
    };
    view.rerender(
      <LanguageProvider>
        <StintStream stint={stint([request, decision])} conversation replay />
      </LanguageProvider>,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: t.timeline.worked }));
    expect(
      screen.getByText(`git add · ${t.needsYou.allowOnce} · ${t.conversation.developer}`),
    ).toHaveAccessibleDescription("Yes, proceed");
    expect(
      screen.getByText(`git add · ${t.needsYou.allowOnce} · ${t.conversation.developer}`),
    ).toBeVisible();
    const cancelled = { ...decision, decision: { outcome: "cancelled" as const } };
    view.rerender(
      <LanguageProvider>
        <StintStream stint={stint([request, cancelled])} conversation replay />
      </LanguageProvider>,
    );
    expect(screen.getByText(`git add · ${t.stints.permissionCancelledShort}`)).toBeVisible();
    view.rerender(
      <LanguageProvider>
        <StintStream stint={{ ...current, status: "interrupted" }} conversation />
      </LanguageProvider>,
    );
    expect(screen.getByText(`git add · ${t.stints.permissionExpired}`)).toBeVisible();
  },
);

test("uncertain replies can be sent again with a new id and undelivered replies remain visible", async () => {
  const user = userEvent.setup();
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 202 }));
  render(
    <StintStream
      conversation
      stint={stint([
        { type: "developer_message", id: "old", text: "Retry me", delivery: "uncertain" },
        { type: "developer_message", id: "lost", text: "Not sent", delivery: "undelivered" },
      ])}
    />,
  );
  expect(screen.getByText("Delivery uncertain")).toBeInTheDocument();
  expect(screen.getByText("Undelivered")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Send again" }));
  expect(fetchMock).toHaveBeenCalledOnce();
  const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
  expect(body.text).toBe("Retry me");
  expect(body.id).not.toBe("old");
  fetchMock.mockRestore();
});

test.each(["en", "zh-CN"] as const)(
  "%s shows formatted turn and preparation durations",
  (language) => {
    localStorage.setItem(languageStorageKey, language);
    const current = stint([
      { type: "message", id: "agent-preparation-1", text: "Setup" },
      { type: "thought", id: "thinking", text: "Inspecting" },
      { type: "message", id: "answer", text: "Answer" },
      { type: "conversation_state", state: "waiting" },
    ]);
    current.firstAgentTurnAt = "2026-10-09T10:00:14Z";
    current.events = current.events.map((event) =>
      event.type === "conversation_state" ? { ...event, at: "2026-10-09T10:13:44Z" } : event,
    );
    render(
      <LanguageProvider>
        <StintStream stint={current} conversation />
      </LanguageProvider>,
    );
    expect(
      screen.getByText(language === "en" ? "Worked for 13 min 30 s" : "工作了 13 分 30 秒"),
    ).toBeVisible();
  },
);

test("the streaming handoff stays visible until its recorded card replaces the message", () => {
  const text = "## Where I stopped\nFinished.\n\n## Unresolved\nNone\n\n## Suggested next\nReview.";
  const current = stint([
    { type: "message", id: "question", text: "Earlier question" },
    { type: "conversation_state", state: "finishing" },
    { type: "message", id: "handoff", text },
  ]);
  const view = render(<StintStream stint={current} conversation />);
  expect(screen.getByText("Finished.")).toBeVisible();
  view.rerender(
    <StintStream
      stint={{
        ...current,
        handoff: {
          stint: "stint",
          agent: "codex",
          stoppedAt: "Finished.",
          unresolved: "None",
          nextStep: "Review.",
        },
      }}
      conversation
    />,
  );
  expect(screen.queryByText("Finished.")).not.toBeInTheDocument();
  expect(screen.getByText("Earlier question")).toBeVisible();
});

test("recovered permission receipts stay with their matching attempt", () => {
  const old = { ...request, attemptId: "old", binding: "reconnecting" as const };
  const live = { ...request, attemptId: "new", binding: "live" as const };
  const failed = {
    type: "permission_delivery" as const,
    requestId: request.requestId,
    attemptId: "old",
    outcome: "failed" as const,
  };
  const view = render(<StintStream stint={stint([old, failed, live])} conversation />);
  expect(screen.getByText(/git add · Could not answer/)).toBeVisible();
  expect(screen.getByText("Waiting for approval")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  const dock = renderDock(stint([old, failed, live])).dock;
  expect(dock.getByRole("button", { name: "Approve" })).toBeEnabled();
  view.unmount();
});

test("permission history identifies the requested command", async () => {
  const command = {
    ...request,
    details: JSON.stringify({ rawInput: { command: ["git", "status"] } }),
  };
  const decision = {
    type: "permission" as const,
    requestId: command.requestId,
    toolCallId: command.toolCallId,
    title: command.title,
    kind: command.kind,
    automatic: false,
    decision: { outcome: "selected" as const, optionId: "allow", kind: "allow_once" },
  };
  render(<StintStream stint={stint([command, decision])} conversation replay />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Worked" }));
  expect(screen.getByText("git status · Allow once · You")).toHaveAccessibleDescription(
    "Yes, proceed",
  );
  expect(screen.getByText("git status · Allow once · You")).toBeVisible();
});

test("Chinese permission history localizes the decision and retains the agent wording as a description", () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const decision = {
    type: "permission" as const,
    requestId: request.requestId,
    toolCallId: request.toolCallId,
    title: request.title,
    kind: request.kind,
    automatic: false,
    decision: { outcome: "selected" as const, optionId: "allow", kind: "allow_once" },
  };
  render(
    <LanguageProvider>
      <StintStream stint={stint([request, decision])} conversation />
    </LanguageProvider>,
  );
  const outcome = screen.getByRole("status");
  expect(outcome).toHaveTextContent("git add · 允许一次 · 你");
  expect(outcome).toHaveAccessibleDescription("Yes, proceed");
});

test("live plan summary expands into the status card", async () => {
  render(
    <StintStream
      conversation
      stint={stint([
        {
          type: "plan",
          id: "plan",
          entries: [
            { content: "Done", priority: "high", status: "completed" },
            { content: "Next", priority: "medium", status: "in_progress" },
          ],
        },
      ])}
    />,
  );
  await userEvent.setup().click(screen.getByText("Tasks 1/2 · Next"));
  expect(screen.getByRole("region", { name: "Stint plan" })).toBeVisible();
  expect(screen.getByText("Next", { exact: true })).toBeVisible();
});

test("copies an assistant message", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  render(
    <StintStream
      conversation
      stint={{ ...stint([{ type: "message", id: "answer", text: "Copy this" }]), waiting: true }}
    />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Copy message" }));
  expect(write).toHaveBeenCalledWith("Copy this");
  expect(screen.getByRole("status")).toHaveTextContent("Copied");
  write.mockRestore();
});

test("plan disclosure focus followed by Enter opens the plan", async () => {
  render(
    <StintStream
      conversation
      stint={stint([
        {
          type: "plan",
          id: "plan",
          entries: [{ content: "Scene task", priority: "medium", status: "in_progress" }],
        },
      ])}
    />,
  );
  const label = screen.getByRole("button", { name: "Tasks 0/1 · Scene task" });
  label.focus();
  expect(label).toHaveFocus();
  await userEvent.setup().keyboard("{Enter}");
  expect(screen.getByRole("region", { name: "Stint plan" })).toBeVisible();
});

test.each(["full", "reduced"] as const)(
  "plan and command entries expand by pointer with %s motion",
  async (motion) => {
    const { setMotion } = await import("./appearance");
    setMotion(motion);
    const current = stint([
      {
        type: "plan",
        id: "plan",
        entries: [{ content: "Scene task", priority: "medium", status: "in_progress" }],
      },
      {
        type: "tool_call",
        toolCallId: "command",
        kind: "execute",
        command: "printf scene",
        output: "Long output",
      },
      { type: "message", id: "answer", text: "Scene answer" },
    ]);
    const user = userEvent.setup();
    render(<StintStream stint={current} conversation />);
    await user.click(screen.getByRole("button", { name: "Tasks 0/1 · Scene task" }));
    expect(screen.getByRole("region", { name: "Stint plan" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "printf scene" }));
    expect(screen.getByText("Long output")).toBeVisible();
    setMotion("system");
  },
);

test("a finished work group exposes its entries after keyboard expansion", async () => {
  const current = {
    ...stint([
      {
        type: "tool_call" as const,
        toolCallId: "command",
        kind: "execute",
        title: "Command 1",
        output: "done",
      },
      { type: "message" as const, id: "answer", text: "Final answer" },
    ]),
    waiting: true,
  };
  const user = userEvent.setup();
  render(<StintStream stint={current} conversation />);
  const turn = screen.getByRole("button", { name: "Worked" });
  turn.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Command 1" })).toBeVisible();
});

test("finished message footer shows copy and localized recorded time, but streaming does not", () => {
  const current = stint([
    { type: "message", id: "answer", text: "Answer", at: "2026-12-03T18:35:00Z" },
  ]);
  const view = render(<StintStream conversation stint={current} />);
  expect(screen.queryByRole("button", { name: "Copy message" })).toBeNull();
  view.rerender(<StintStream conversation stint={{ ...current, waiting: true }} />);
  expect(screen.getByRole("button", { name: "Copy message" })).toBeVisible();
  expect(view.container.querySelector("time")).toHaveAttribute("datetime", "2026-12-03T18:35:00Z");
  expect(view.container.querySelector("time")).toHaveTextContent(
    new Intl.DateTimeFormat("en", { timeStyle: "short" }).format(new Date("2026-12-03T18:35:00Z")),
  );
});

test("only the terminal message of a completed or interrupted turn has a footer", async () => {
  const current = stint([
    { type: "message", id: "first", text: "Intermediate" },
    { type: "tool_call", toolCallId: "work", title: "Work" },
    { type: "message", id: "last", text: "Terminal" },
  ]);
  const view = render(<StintStream conversation stint={current} />);
  expect(screen.queryByRole("button", { name: "Copy message" })).toBeNull();
  view.rerender(<StintStream conversation stint={{ ...current, waiting: true }} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Worked" }));
  expect(screen.getAllByRole("button", { name: "Copy message" })).toHaveLength(1);
  expect(screen.getByText("Intermediate").closest(".stint-event-message")).not.toContainElement(
    screen.getByRole("button", { name: "Copy message" }),
  );
  view.rerender(<StintStream conversation stint={{ ...current, status: "interrupted" }} />);
  expect(screen.getAllByRole("button", { name: "Copy message" })).toHaveLength(1);
});

test("replay retains an intermediate message inside its completed turn", async () => {
  const current = stint([
    { type: "message", id: "first", text: "Latest fixture message" },
    { type: "message", id: "intermediate", text: "Intermediate footer check" },
    { type: "message", id: "terminal", text: "Terminal footer check" },
    {
      type: "developer_message",
      id: "reply",
      text: "Continue fixture turn",
      delivery: "delivered",
    },
  ]);
  const user = userEvent.setup();
  render(<StintStream conversation replay stint={{ ...current, status: "finished" }} />);
  expect(screen.getByText("Terminal footer check")).toBeVisible();
  expect(screen.queryByText("Latest fixture message")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Worked" }));
  expect(screen.getByText("Latest fixture message")).toBeVisible();
  expect(screen.getAllByRole("button", { name: "Copy message" })).toHaveLength(1);
});

test("conversation message spacing follows work rows without adding work dividers", () => {
  const current = stint([
    { type: "tool_call", toolCallId: "command", kind: "execute", title: "Inspect" },
    { type: "message", id: "after-work", text: "After work" },
    { type: "developer_message", id: "reply", text: "Reply", delivery: "queued" },
    { type: "message", id: "after-reply", text: "After reply" },
  ]);
  render(<StintStream stint={current} conversation />);
  expect(screen.getByText("After work").closest(".stint-event-message")).toHaveClass(
    "py-(--conversation-message-padding)",
  );
  expect(screen.getByText("After reply").closest(".stint-event-message")).toHaveClass(
    "py-(--conversation-message-padding)",
  );
  expect(screen.getByRole("button", { name: "Inspect" }).closest("details")).not.toHaveClass(
    "border-b",
  );
});

test("question history shows answers and expiry as read-only rows", () => {
  const active = stint([
    {
      type: "question_request",
      requestId: "q",
      message: "Choose",
      questions: [],
      schema: { type: "object", properties: {} },
    },
    { type: "question_answer", requestId: "q", answers: {}, outcome: "expired" },
  ]);
  render(<StintStream stint={active} conversation />);
  expect(screen.getByText(/Input requested/)).toHaveTextContent("Choose");
  expect(
    screen.getByText(/Input requested/).parentElement?.querySelector("svg"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/This question expired/).parentElement?.querySelector("svg"),
  ).toBeInTheDocument();
  expect(screen.getByText(/This question expired/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Submit" })).not.toBeInTheDocument();
});

test("Chinese live handoff headings are localized while machine text and unrelated headings remain unchanged", () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const text =
    "## Where I stopped\n已完成。\n## Unresolved\n需确认范围。\n## Suggested next\n检查结果。";
  const live = stint([
    { type: "message", id: "earlier", text: "## Where I stopped\nA normal message" },
    { type: "conversation_state", state: "finishing" },
    { type: "message", id: "handoff", text },
  ]);
  render(
    <LanguageProvider>
      <StintStream stint={live} />
    </LanguageProvider>,
  );
  expect(screen.getByRole("heading", { name: "Where I stopped" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "停在哪里" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "未解决" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "建议的下一步" })).toBeVisible();
  expect(
    live.events.find((event) => event.type === "message" && event.id === "handoff"),
  ).toMatchObject({ text });
});

test("Chinese conversation localizes the live handoff without changing its event", () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const text =
    "## Where I stopped\n已完成。\n## Unresolved\n需确认范围。\n## Suggested next\n检查结果。";
  const live = stint([
    { type: "conversation_state", state: "finishing" },
    { type: "message", id: "handoff", text },
  ]);
  render(
    <LanguageProvider>
      <StintStream stint={live} conversation />
    </LanguageProvider>,
  );
  expect(screen.getByRole("heading", { name: "停在哪里" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "未解决" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "建议的下一步" })).toBeVisible();
  expect(
    live.events.find((event) => event.type === "message" && event.id === "handoff"),
  ).toMatchObject({ text });
});

test("a permission is attached to its matching tool step", () => {
  const tool = { type: "tool_call" as const, toolCallId: "git", kind: "execute", title: "Run git" };
  const thought = { type: "thought" as const, id: "before-tool", text: "Inspect" };
  const view = render(<StintStream stint={stint([thought, tool, request])} conversation />);
  const row = view.container.querySelector<HTMLElement>("[data-timeline-permission-id]");
  if (!row) throw new Error("Missing permission row");
  expect(screen.queryByRole("button", { name: "Run git" })).toBeNull();
  expect(within(row).getByText("git add")).toBeVisible();
  expect(within(row).queryByRole("button", { name: "Approve" })).toBeNull();
  const { dock } = renderDock(stint([thought, tool, request]));
  expect(dock.getByRole("button", { name: "Approve" })).toBeEnabled();
});

test("matched command carries the approval line and focuses the localized primary option", async () => {
  const tool = {
    type: "tool_call" as const,
    toolCallId: "git",
    kind: "execute",
    command: "printf demo > file",
  };
  const pending = {
    ...request,
    title: "Write probe file",
    details: JSON.stringify({ rawInput: { command: "printf demo > file" } }),
  };
  const view = render(<StintStream stint={stint([tool, pending])} conversation />);
  const row = view.container.querySelector<HTMLElement>("[data-timeline-permission-id]");
  if (!row) throw new Error("Missing approval");
  expect(screen.queryByText("Write probe file")).toBeNull();
  expect(within(row).getByText("printf demo > file")).toBeVisible();
  expect(within(row).queryByRole("button", { name: "Approve" })).toBeNull();
  const { dock } = renderDock(stint([tool, pending]));
  const approve = dock.getByRole("button", { name: "Approve" });
  expect(approve).toHaveAccessibleDescription("Yes, proceed");
  expect(approve).not.toHaveFocus();
  expect(dock.getByRole("button", { name: "Decline" })).toBeVisible();
  expect(dock.queryByRole("button", { name: "More" })).toBeNull();
  expect(dock.getByRole("button", { name: "Show details" })).toBeVisible();
});

test.each(["en", "zh-CN"] as const)(
  "%s approval labels retain agent names as descriptions",
  async (language) => {
    const { en } = await import("./i18n/en");
    const { zhCN } = await import("./i18n/zh-CN");
    const t = language === "en" ? en : zhCN;
    localStorage.setItem(languageStorageKey, language);
    const pending = {
      ...request,
      options: [
        { optionId: "a", name: "Agent allow", kind: "allow_once" as const },
        { optionId: "r", name: "Agent reject", kind: "reject_once" as const },
        { optionId: "aa", name: "Agent always allow", kind: "allow_always" as const },
        { optionId: "ra", name: "Agent always reject", kind: "reject_always" as const },
        { optionId: "other", name: "Agent custom", kind: "future_kind" as "allow_once" },
      ],
    };
    const user = userEvent.setup();
    const { dock } = renderDock(stint([pending]));
    expect(
      dock.getByRole("button", { name: t.conversation.approvalApprove }),
    ).toHaveAccessibleDescription("Agent allow");
    expect(
      dock.getByRole("button", { name: t.conversation.approvalDecline }),
    ).toHaveAccessibleDescription("Agent reject");
    await user.click(dock.getByRole("button", { name: t.conversation.approvalMore }));
    expect(screen.getByRole("menuitem", { name: "Agent custom" })).toBeVisible();
    expect(
      screen.getByRole("menuitem", { name: t.conversation.approvalAlwaysApprove }),
    ).toHaveAccessibleDescription("Agent always allow");
    expect(
      screen.getByRole("menuitem", { name: t.conversation.approvalAlwaysDecline }),
    ).toHaveAccessibleDescription("Agent always reject");
  },
);

test("the recorded brief is expandable, with existing brief details as a fallback", async () => {
  const user = userEvent.setup();
  const current = stint();
  current.brief = {
    ...current.brief,
    prompt:
      "/grill-with-docs .scratch/example/\n\nWhat the developer asked for:\nBuild a useful feature.\n\nPreserve the important details.\n\nWork item folder: .scratch/example/\n\n## Full brief ending",
  };
  const view = render(<StintStream stint={current} conversation briefStage="Clarify" />);
  const brief = screen.getByText("Show full brief").closest("details");
  const summary = brief?.querySelector("summary");
  expect(summary).toHaveTextContent("Clarify brief");
  expect(summary).toHaveTextContent("Build a useful feature.");
  expect(summary).toHaveTextContent("Preserve the important details.");
  expect(summary).not.toHaveTextContent("/grill-with-docs");
  expect(summary).not.toHaveTextContent("Work item folder");
  expect(summary).toHaveClass("list-none");
  expect(brief).not.toHaveAttribute("open");
  await user.click(screen.getByText("Show full brief"));
  expect(brief).toHaveAttribute("open");
  expect(
    within(brief as HTMLElement).getByRole("heading", { name: "Full brief ending" }),
  ).toBeVisible();
  view.rerender(
    <StintStream
      stint={{ ...current, brief: { ...current.brief, prompt: "", skill: "inspect" } }}
      conversation
    />,
  );
  expect((brief as HTMLElement).querySelector("p")).toHaveTextContent("inspect");
});

test("finished and live steps show commands, grouped read paths, edits and first-line thoughts", async () => {
  const events: StintEvent[] = [
    { type: "thought", id: "thought-row", text: "First line of thought\nMore detail" },
    {
      type: "tool_call",
      toolCallId: "read-one",
      kind: "read",
      locations: [{ path: "/worktree/a.ts" }],
    },
    {
      type: "tool_call",
      toolCallId: "read-two",
      kind: "read",
      locations: [{ path: "/worktree/b.ts" }],
    },
    {
      type: "tool_call",
      toolCallId: "cmd",
      kind: "execute",
      command: "printf hello",
      output: "hello output",
    },
    {
      type: "tool_call",
      toolCallId: "edit",
      kind: "edit",
      locations: [{ path: "/worktree/c.ts" }],
    },
    {
      type: "file_edit",
      toolCallId: "edit",
      path: "/worktree/c.ts",
      oldText: "old\n",
      newText: "new\n",
    },
  ];
  const user = userEvent.setup();
  const current = stint(events);
  current.worktree.path = "/worktree";
  const view = render(<StintStream stint={current} conversation />);
  await user.click(
    screen.getByRole("button", { name: "Ran 1 command, edited 1 file, performed 2 other actions" }),
  );
  expect(screen.getByRole("button", { name: "First line of thought" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /1 thought/ })).toBeNull();
  expect(screen.getByText("Read 2 files")).toBeVisible();
  expect(screen.getByRole("button", { name: "Read a.ts" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Read b.ts" })).toBeVisible();
  expect(screen.getByRole("button", { name: "printf hello" })).toBeVisible();
  expect(screen.getByRole("group", { name: "1 additions, 1 deletions" })).toBeVisible();
  expect(screen.getAllByRole("button", { name: /c.ts/ })).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "First line of thought" }));
  expect(screen.getByText(/More detail/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "printf hello" }));
  expect(screen.getByText("hello output")).toBeVisible();
  view.rerender(
    <StintStream stint={{ ...current, status: "finished", waiting: false }} conversation replay />,
  );
  await user.click(screen.getByRole("button", { name: "Worked" }));
  await user.click(
    screen.getByRole("button", { name: "Ran 1 command, edited 1 file, performed 2 other actions" }),
  );
  expect(screen.getByRole("button", { name: "printf hello" })).toBeVisible();
  expect(screen.getByText("Read 2 files")).toBeVisible();
});

test("completed tasks use the last task and hide uniform priority", async () => {
  const current = stint([
    {
      type: "plan",
      id: "tasks",
      entries: [
        { content: "One", priority: "high", status: "completed" },
        { content: "Two", priority: "high", status: "completed" },
      ],
    },
  ]);
  render(<StintStream stint={current} conversation />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Tasks 2/2 · Two" }));
  const list = screen.getByRole("region", { name: "Stint plan" });
  expect(within(list).getAllByText("completed")).toHaveLength(2);
  expect(within(list).queryByText("High priority")).toBeNull();
  expect(list).not.toHaveClass("bg-muted");
});

test("task statuses are localized and mixed priorities are shown", async () => {
  const { zhCN } = await import("./i18n/zh-CN");
  localStorage.setItem(languageStorageKey, "zh-CN");
  render(
    <LanguageProvider>
      <StintStream
        conversation
        stint={stint([
          {
            type: "plan",
            id: "p",
            entries: [
              { content: "Done", priority: "high", status: "completed" },
              { content: "Next", priority: "low", status: "pending" },
            ],
          },
        ])}
      />
    </LanguageProvider>,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: `${zhCN.timeline.tasks(1, 2)} · Next` }));
  const plan = screen.getByRole("region", { name: zhCN.stints.stintPlan });
  expect(within(plan).getByText(zhCN.stints.progress.completed)).toBeInTheDocument();
  expect(within(plan).getByText(zhCN.stints.progress.pending)).toBeInTheDocument();
  expect(within(plan).getByText(zhCN.timeline.priority.high)).toBeVisible();
  expect(within(plan).getByText(zhCN.timeline.priority.low)).toBeVisible();
});

test("automatic permission is a quiet single timeline record", async () => {
  const auto = { ...request, automatic: true };
  const decision = {
    type: "permission" as const,
    requestId: auto.requestId,
    toolCallId: auto.toolCallId,
    title: auto.title,
    kind: auto.kind,
    automatic: true,
    decision: { outcome: "selected" as const, optionId: "allow", kind: "allow_once" },
  };
  render(
    <StintStream conversation replay stint={{ ...stint([auto, decision]), status: "finished" }} />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Worked" }));
  const row = screen.getByText(/git add · Automatic · Allow once/);
  expect(row).toHaveAccessibleDescription("Yes, proceed");
  expect(row).toBeVisible();
  expect(row.closest("section")).toBeNull();
});

test("queued and withdrawn replies stay out of the conversation stream", () => {
  const view = render(
    <StintStream
      stint={stint([
        { type: "developer_message", id: "q", text: "Queued text", delivery: "queued" },
        { type: "developer_message", id: "w", text: "Withdrawn text", delivery: "withdrawn" },
        { type: "developer_message", id: "d", text: "Delivered text", delivery: "delivered" },
        { type: "developer_message", id: "u", text: "Undelivered text", delivery: "undelivered" },
        { type: "developer_message", id: "x", text: "Uncertain text", delivery: "uncertain" },
      ])}
      conversation
    />,
  );
  expect(view.queryByText("Queued text")).toBeNull();
  expect(view.queryByText("Withdrawn text")).toBeNull();
  expect(view.getByText("Delivered text")).toBeVisible();
  expect(view.getByText("Undelivered text")).toBeVisible();
  expect(view.getByText("Uncertain text")).toBeVisible();
  view.rerender(
    <StintStream
      stint={stint([
        { type: "developer_message", id: "q", text: "Queued text", delivery: "queued" },
        { type: "reply_delivery", id: "q", delivery: "delivered" },
      ])}
      conversation
    />,
  );
  expect(view.getByText("Queued text")).toBeVisible();
});

test("an arriving permission does not steal focus from a reply being typed", async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={recoverySnapshot(stint([]))} />);
  const reply = screen.getByRole("textbox", { name: "Reply to the agent" });
  await user.click(reply);
  await user.type(reply, "draft reply");
  view.rerender(<Board snapshot={recoverySnapshot(stint([request]))} />);
  const dock = within(screen.getByRole("region", { name: "Your attention" }));
  expect(dock.getByRole("button", { name: "Approve" })).toBeVisible();
  expect(reply).toHaveFocus();
  expect(reply).toHaveValue("draft reply");
});

test("permission without a command or paths shows the request title", () => {
  const tool = {
    type: "tool_call" as const,
    toolCallId: "git",
    kind: "other",
    title: "Short tool title",
  };
  const pending = { ...request, title: "Run the agent-specific action", details: "{}" };
  const view = render(<StintStream stint={stint([tool, pending])} conversation />);
  const row = view.container.querySelector<HTMLElement>("[data-timeline-permission-id]");
  if (!row) throw new Error("Missing permission row");
  expect(within(row).getByText("Run the agent-specific action")).toBeVisible();
});

test("full 40 kB command from request details wins over the attached tool's cut title", () => {
  const command = `git apply <<'PATCH'\n${"x".repeat(40_000)}\nPATCH`;
  const tool = {
    type: "tool_call" as const,
    toolCallId: "git",
    kind: "execute",
    title: "git apply…",
    command: "git apply…",
  };
  const pending = { ...request, details: JSON.stringify({ rawInput: { command } }) };
  const view = render(<StintStream stint={stint([tool, pending])} conversation />);
  const row = view.container.querySelector<HTMLElement>("[data-timeline-permission-id]");
  if (!row) throw new Error("Missing permission row");
  expect(row.querySelector("[data-approval-detail=complete]")?.textContent).toBe(command);
});
