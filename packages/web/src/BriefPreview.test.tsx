// SPDX-License-Identifier: Apache-2.0
import {
  builtInWorkflows,
  compileBrief,
  createMemoryRepoFiles,
  indexProject,
} from "@stintwork/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { antigravityProfile, codexProfile, grokProfile } from "../../agents/src/profiles";
import { TicketBriefPreview } from "./BriefPreview";
import { en } from "./i18n/en";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { zhCN } from "./i18n/zh-CN";
import { Sheet, SheetContent, SheetTitle } from "./ui/Sheet";
import { WorkItemDrawer } from "./WorkItemDrawer";

test.each(["Escape", "outside"])(
  "brief preview contains focus and only dismisses itself with %s",
  async (dismissal) => {
    const user = userEvent.setup();
    const closeParent = vi.fn();
    vi.stubGlobal("fetch", previewFetch());
    render(
      <Sheet open onOpenChange={closeParent}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Work item details</SheetTitle>
          <TicketBriefPreview item={item} ticket={ticket} />
        </SheetContent>
      </Sheet>,
    );
    const start = screen.getByRole("button", { name: /^Start(?: .+)? stint$/ });
    await user.click(start);
    await screen.findByRole("heading", { name: `Reads ${brief.pointers.length} files` });
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Start" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close brief preview" })).toHaveFocus();
    if (dismissal === "Escape") await user.keyboard("{Escape}");
    else fireEvent.pointerDown(document.body);
    await waitFor(() => expect(start).toHaveFocus());
    expect(screen.queryByRole("dialog", { name: "Brief preview" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Work item details" })).toBeInTheDocument();
    expect(closeParent).not.toHaveBeenCalled();
  },
);

const ticketPath = ".scratch/first-stint/issues/02-brief-preview.md";
const specPath = ".scratch/first-stint/spec.md";
const files = createMemoryRepoFiles({
  "AGENTS.md": "Conventions",
  "GLOSSARY.md": "Terms",
  "docs/adr/0001-files.md": "# Files are the source of truth",
  [specPath]: "# The first stint",
  [ticketPath]: "# 02 — Brief preview\nStatus: ready-for-agent\nBlocked by: none",
});
const item = indexProject(files, { name: "Stintwork" }).workItems[0];
const ticket = item.tickets[0];

test.each([
  [true, false, "此工单已解决。"],
  [false, true, "被工单 01, 12 阻塞。"],
])("Chinese brief explains why a ticket cannot start (%s, %s)", (resolved, blocked, reason) => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  render(
    <LanguageProvider>
      <TicketBriefPreview
        item={item}
        ticket={{ ...ticket, resolved, blocked, blockedBy: [1, 12] }}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText(reason)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^开始.* Stint$/ })).toBeDisabled();
  localStorage.removeItem(languageStorageKey);
  localStorage.removeItem("stintwork.modelPicker");
});
const agents = [codexProfile];

test.each(["close", "unmount"])("%s cancels a pending preparation request", async (action) => {
  let signal: AbortSignal | undefined;
  const load = previewFetch();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, options?: RequestInit) => {
      if (url !== "/api/stints") return load(url);
      signal = options?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }),
  );
  const user = userEvent.setup();
  const view = render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  await screen.findByRole("heading", { name: en.stints.fullPrompt });
  await user.click(screen.getByRole("button", { name: en.stints.start }));
  expect(signal?.aborted).toBe(false);
  if (action === "close")
    await user.click(screen.getByRole("button", { name: en.stints.closeBrief }));
  else view.unmount();
  expect(signal?.aborted).toBe(true);
});

const brief = compileBrief({
  files,
  workItem: item,
  stage: builtInWorkflows.feature.stages[3],
  ticket,
});

function previewFetch(preview = brief) {
  return vi.fn(
    async (url: string) =>
      new Response(JSON.stringify(url === "/api/agents" ? { agents } : preview)),
  );
}

test("manual start displays the work item's model and lets the server apply its current choice", async () => {
  const preview = {
    ...brief,
    agent: "codex",
    modelChoice: { agent: "codex", model: "chosen-model" },
  };
  const load = previewFetch(preview);
  let body: Record<string, unknown> | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url !== "/api/stints") return load(url);
      body = JSON.parse(options?.body as string);
      return new Response(JSON.stringify({ reason: "Fixture" }), { status: 409 });
    }),
  );
  const user = userEvent.setup();
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  await screen.findByRole("heading", { name: en.stints.fullPrompt });
  expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("chosen-model");
  await user.click(screen.getByRole("button", { name: en.stints.start }));
  expect(body).toMatchObject({ agent: "codex" });
  expect(body).not.toHaveProperty("model");
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
  localStorage.removeItem(languageStorageKey);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([
  ["en", "Start stint", `Reads ${brief.pointers.length} files`, "Start", "Codex’s sandbox"],
  ["zh-CN", "开始 Stint", `读取 ${brief.pointers.length} 个文件`, "开始", "Codex 的沙盒"],
])(
  "%s brief announces a start refusal once, separately from the safety warning",
  async (language, open, ready, start, warning) => {
    localStorage.setItem(languageStorageKey, language);
    const load = previewFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/stints"
          ? new Response(JSON.stringify({ reason: "Fixture start refusal." }), { status: 409 })
          : load(url),
      ),
    );
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <TicketBriefPreview item={item} ticket={ticket} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: open }));
    await screen.findByRole("heading", { name: ready });
    const action = screen.getByRole("button", { name: start });
    await waitFor(() => expect(action).toBeEnabled());
    await user.click(action);
    await screen.findByText("Fixture start refusal.");
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts.filter((alert) => alert.textContent === "Fixture start refusal.")).toHaveLength(
      1,
    );
    expect(alerts.filter((alert) => alert.textContent?.includes(warning))).toHaveLength(1);
    expect(action).toBeEnabled();
  },
);

test("Chinese brief translates the Codex permission warning, not the agent prompt", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  vi.stubGlobal("fetch", previewFetch());
  render(
    <LanguageProvider>
      <TicketBriefPreview item={item} ticket={ticket} />
    </LanguageProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: /^开始.* Stint$/ }));
  expect(
    await screen.findByText(
      "Codex 的沙盒可以不经问询执行命令。Stintwork 只能控制 Codex 发出的请求；命令和工作树外的访问可能不会产生请求。",
      { selector: "p" },
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      (_text, element) => element?.tagName === "PRE" && element.textContent === brief.prompt,
    ),
  ).toBeInTheDocument();
});

test("Chinese brief translates pointer reasons, preserving paths, decision titles and the prompt", async () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  vi.stubGlobal("fetch", previewFetch());
  render(
    <LanguageProvider>
      <TicketBriefPreview item={item} ticket={ticket} />
    </LanguageProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: /^开始.* Stint$/ }));
  expect((await screen.findByText(/项目约定与 Agent 指令/)).closest("li")).toHaveTextContent(
    "AGENTS.md",
  );
  expect(
    screen.getByText(/决策记录：Files are the source of truth/).closest("li"),
  ).toHaveTextContent("docs/adr/0001-files.md");
  expect(
    screen.getByText(
      (_text, element) => element?.tagName === "PRE" && element.textContent === brief.prompt,
    ),
  ).toBeInTheDocument();
});

test("resume preview shows the checkpoint alongside the handoff and changed spec", async () => {
  const resumed = compileBrief({
    files,
    workItem: item,
    stage: builtInWorkflows.feature.stages[3],
    ticket,
    checkpointCommit: "0123456789abcdef",
    lastHandoff: {
      stint: "previous",
      agent: "codex",
      stoppedAt: "Code written",
      unresolved: "Checks remain",
      nextStep: "Review changes",
    },
    changedPaths: [specPath],
  });
  vi.stubGlobal("fetch", previewFetch(resumed));
  render(<WorkItemDrawer item={item} onClose={() => {}} />);
  await userEvent.setup().click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  const sheet = within(screen.getByRole("dialog", { name: "Brief preview" }));
  await sheet.findByRole("heading", { name: "Checkpoint commit" });
  expect(sheet.getByText("0123456789abcdef", { selector: "code" })).toBeInTheDocument();
  expect(
    sheet.getByRole("heading", { name: "Last handoff (previous, codex)" }),
  ).toBeInTheDocument();
  expect(sheet.getByText("Checks remain", { selector: "dd" })).toBeInTheDocument();
  const changes = sheet
    .getByRole("heading", { name: "Changed since the last handoff" })
    .closest("section");
  expect(
    within(changes as HTMLElement).getByText(specPath, { selector: "code" }),
  ).toBeInTheDocument();
});

test("opens the drawer's brief sheet, shows every section and copies the exact prompt", async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const fetch = previewFetch();
  vi.stubGlobal("fetch", fetch);
  render(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  const preview = within(screen.getByRole("dialog", { name: "Brief preview" }));
  await preview.findByRole("heading", { name: `Reads ${brief.pointers.length} files` });
  for (const heading of ["Model", `Reads ${brief.pointers.length} files`, "Full prompt"]) {
    expect(preview.getByRole("heading", { name: heading })).toBeInTheDocument();
  }
  expect(preview.getByText("First stint: no earlier handoff.")).toHaveClass(
    "text-muted-foreground",
  );
  expect(preview.queryByRole("heading", { name: "Last handoff" })).not.toBeInTheDocument();
  expect(
    preview.queryByRole("heading", { name: "Changed since the last handoff" }),
  ).not.toBeInTheDocument();
  expect(
    preview.getByText(
      (_text, element) => element?.tagName === "PRE" && element.textContent === brief.prompt,
    ),
  ).toHaveClass("whitespace-pre-wrap");
  for (const pointer of brief.pointers) {
    expect(preview.getByText(pointer.path, { selector: "li code" })).toBeInTheDocument();
    expect(
      preview.getByText(pointer.path, { selector: "li code" }).closest("li"),
    ).toHaveTextContent(pointer.reason.text);
  }

  expect(preview.getByRole("button", { name: "Model" })).toHaveTextContent("Codex");
  await user.click(preview.getByRole("button", { name: "Model" }));
  expect(screen.getByRole("button", { name: "Codex" })).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.getAllByRole("option")).toHaveLength(1);
  await user.keyboard("{Escape}");
  expect(preview.getByRole("button", { name: "Start" })).toBeEnabled();
  expect(preview.getByText(/Working instructions:/, { selector: "pre" }).textContent).toBe(
    brief.prompt,
  );
  await user.click(preview.getByRole("button", { name: "Copy prompt" }));
  expect(writeText).toHaveBeenCalledWith(brief.prompt);
  expect(preview.getByRole("status")).toHaveTextContent("Copied");
  expect(fetch).toHaveBeenCalledWith(
    "/api/work-items/first-stint/tickets/2/brief-preview",
    expect.objectContaining({ cache: "no-store", signal: expect.any(AbortSignal) }),
  );
  expect(fetch).toHaveBeenCalledWith(
    "/api/agents",
    expect.objectContaining({ cache: "no-store", signal: expect.any(AbortSignal) }),
  );
  expect(fetch).toHaveBeenCalledTimes(5);
});

test("blocked and resolved implementation tickets show disabled reasons, and Ship cannot start", () => {
  const fetch = previewFetch();
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(
    <TicketBriefPreview item={item} ticket={{ ...ticket, blocked: true, blockedBy: [1] }} />,
  );
  expect(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ })).toHaveAccessibleDescription(
    "Blocked by ticket 01.",
  );
  rerender(<TicketBriefPreview item={item} ticket={{ ...ticket, resolved: true }} />);
  expect(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ })).toHaveAccessibleDescription(
    "This ticket is resolved.",
  );
  rerender(<WorkItemDrawer item={{ ...item, stage: "ship" }} onClose={vi.fn()} />);
  for (const action of screen.getAllByRole("button", { name: /^Start(?: .+)? stint$/ })) {
    expect(action).toBeDisabled();
    expect(action).toHaveAccessibleDescription("This stage has no stint skill.");
  }
  expect(fetch.mock.calls.every(([url]) => url === "/api/agents")).toBe(true);
});

test("Escape closes only the preview and returns focus to Start stint", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("fetch", previewFetch());
  const closeDrawer = vi.fn();
  render(<WorkItemDrawer item={item} onClose={closeDrawer} />);
  const start = screen.getByRole("button", { name: /^Start(?: .+)? stint$/ });
  await user.click(start);
  await screen.findByRole("heading", { name: `Reads ${brief.pointers.length} files` });
  expect(screen.getByRole("button", { name: "Close brief preview" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Brief preview" })).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "The first stint" })).toBeInTheDocument();
  expect(start).toHaveFocus();
  expect(closeDrawer).not.toHaveBeenCalled();
});

test("load failures display the server reason without enabling Start", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ reason: "Blocked by ticket 01." }), { status: 409 }),
      ),
  );
  render(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  expect(
    await within(screen.getByRole("dialog", { name: "Brief preview" })).findByRole("alert"),
  ).toHaveTextContent("Blocked by ticket 01.");
  expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Copy prompt" })).not.toBeInTheDocument();
});

test("closing during loading cancels the preview request, and a live resolved ticket removes the sheet", async () => {
  const user = userEvent.setup();
  const fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  expect(
    within(screen.getByRole("dialog", { name: "Brief preview" })).getByRole("status"),
  ).toHaveTextContent("Reading the brief…");
  const signal: AbortSignal = fetch.mock.calls[1][1].signal;
  expect(fetch.mock.calls[2][1].signal).toBe(signal);
  fireEvent.click(screen.getByRole("button", { name: "Close brief preview" }));
  expect(signal.aborted).toBe(true);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  rerender(
    <WorkItemDrawer
      item={{ ...item, tickets: [{ ...ticket, resolved: true }] }}
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByRole("dialog", { name: "Brief preview" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "Tickets" }));
  expect(screen.getByText("Resolved")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Start(?: .+)? stint$/ })).not.toBeInTheDocument();
  rerender(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ })).toBeEnabled();
  expect(screen.queryByRole("dialog", { name: "Brief preview" })).not.toBeInTheDocument();
});

test("clipboard failure keeps the full prompt available for manual copying", async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Clipboard denied"));
  vi.stubGlobal("fetch", previewFetch());
  render(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  await user.click(await screen.findByRole("button", { name: "Copy prompt" }));
  await waitFor(() =>
    expect(
      within(screen.getByRole("dialog", { name: "Brief preview" })).getByRole("status"),
    ).toHaveTextContent("Could not copy. Select the prompt to copy it manually."),
  );
  expect(screen.getByText(/Working instructions:/, { selector: "pre" }).textContent).toBe(
    brief.prompt,
  );
});

test("future handoff and changed-path inputs render as structured brief sections", async () => {
  const user = userEvent.setup();
  const resumed = compileBrief({
    files,
    workItem: item,
    stage: builtInWorkflows.feature.stages[3],
    ticket,
    lastHandoff: {
      stint: "stint-001",
      agent: "Codex",
      stoppedAt: "Compiler ready",
      unresolved: "Sheet missing",
      nextStep: "Build the sheet",
    },
    changedPaths: [specPath],
  });
  vi.stubGlobal("fetch", previewFetch(resumed));
  render(<WorkItemDrawer item={item} onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  expect(
    await screen.findByRole("heading", { name: "Last handoff (stint-001, Codex)" }),
  ).toBeInTheDocument();
  for (const text of [
    "Where it stopped",
    "Compiler ready",
    "What is unresolved",
    "Sheet missing",
    "Suggested next step",
    "Build the sheet",
  ]) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
  expect(screen.getAllByText(specPath, { selector: "li code" })).toHaveLength(2);
});

test.each(["en", "zh-CN"] as const)(
  "%s preparation streams source, confirms before download, cancels and retries",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const encode = new TextEncoder();
    const send = (event: unknown) =>
      controller.enqueue(encode.encode(`${JSON.stringify(event)}\n`));
    let starts = 0;
    const load = previewFetch();
    const fetch = vi.fn(async (url: string) => {
      if (url === "/api/stints") {
        starts++;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(value) {
              controller = value;
            },
          }),
          { headers: { "Content-Type": "application/x-ndjson" } },
        );
      }
      if (url.endsWith("/stop")) {
        send({ type: "result", status: 503, body: { reason: "Cancelled" } });
        controller.close();
        return new Response("{}", { status: 202 });
      }
      if (url.endsWith("/confirm-agent")) return new Response("{}");
      return load(url);
    });
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <TicketBriefPreview item={item} ticket={ticket} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }));
    await screen.findByRole("heading", { name: t.stints.fullPrompt });
    await user.click(screen.getByRole("button", { name: t.stints.start }));
    const progress = {
      source: "bundled",
      reason: "below-tested-range",
      phase: "confirm",
      adapterVersion: "2.1.1",
      executable: { path: "/cache/selected/codex", version: "0.159.3" },
      downloadBytes: 136113744,
    };
    await act(async () => send({ type: "preparation", stintId: "preparing", progress }));
    expect(
      await screen.findByText(`${t.stints.preparation.source}: ${t.stints.preparation.bundled}`),
    ).toBeInTheDocument();
    expect(screen.getByText(t.stints.preparation.bundledNotice(136))).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText("/cache/selected/codex")).not.toBeVisible();
    await user.click(screen.getByText(t.stints.preparation.details, { exact: true }));
    expect(screen.getByText("/cache/selected/codex")).toBeVisible();
    expect(fetch.mock.calls.some(([url]) => url.endsWith("/confirm-agent"))).toBe(false);
    await user.click(screen.getByRole("button", { name: t.stints.preparation.confirm }));
    expect(fetch).toHaveBeenCalledWith("/api/stints/preparing/confirm-agent", { method: "POST" });
    await act(async () =>
      send({
        type: "preparation",
        stintId: "preparing",
        progress: { source: "bundled", reason: "below-tested-range", phase: "installing" },
      }),
    );
    expect(
      screen
        .getByText(t.stints.preparation.phases.installing, { exact: true })
        .closest('[role="status"]'),
    ).toHaveAttribute("role", "status");
    const indicator = screen.getByRole("progressbar", { name: t.stints.preparation.progress });
    expect(indicator).not.toHaveAttribute("aria-valuenow");
    expect(indicator.querySelector("svg")).toHaveClass("motion-safe:animate-spin");
    expect(screen.getByText(/Codex 0.159.3/)).toBeInTheDocument();
    expect(screen.getByText("/cache/selected/codex")).toBeVisible();
    expect(screen.getByText(t.stints.preparation.bundledNotice(136))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.stints.preparation.cancel }));
    const retry = await screen.findByRole("button", { name: t.stints.preparation.retry });
    expect(retry).toBeEnabled();
    await user.click(retry);
    expect(starts).toBe(2);
    await act(async () => {
      send({
        type: "availability",
        agent: "codex",
        availability: { available: false, canStart: true, kind: "preparation-failed" },
      });
      send({ type: "result", status: 503, body: { reason: "Offline fixture failure" } });
      controller.close();
    });
    expect(await screen.findByText("Offline fixture failure")).toHaveAttribute("role", "alert");
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }),
    ).toHaveFocus();
  },
);

test.each([
  "not-prepared",
  "missing-executable",
  "login-required",
  "incompatible",
  "preparation-failed",
  "ready",
] as const)("%s is honest and recoverable in the stint-start picker", async (state) => {
  const agent = {
    ...codexProfile,
    availability: {
      available: state === "ready",
      kind: state === "ready" ? undefined : state,
      canStart: true,
      selection: { source: "bundled", reason: "missing", adapterVersion: "2.1.1" },
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url === "/api/agents" ? { agents: [agent] } : brief)),
    ),
  );
  const user = userEvent.setup();
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  expect(await screen.findByText(en.stints.preparation.states[state])).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  if (state === "login-required")
    expect(screen.getByText("codex login", { selector: "code" })).toBeInTheDocument();
});

test("closing an explicit start cancels it; cancellation is available during version inspection", async () => {
  const user = userEvent.setup();
  let controller: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | undefined;
  const load = previewFetch();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url !== "/api/stints") return load(url);
      signal = options?.signal as AbortSignal;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(value) {
            controller = value;
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }),
  );
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  const trigger = screen.getByRole("button", { name: /^Start(?: .+)? stint$/ });
  await user.click(trigger);
  await screen.findByRole("heading", { name: "Full prompt" });
  await user.click(screen.getByRole("button", { name: "Start" }));
  await act(async () =>
    controller.enqueue(
      new TextEncoder().encode(`${JSON.stringify({ type: "starting", stintId: "inspecting" })}\n`),
    ),
  );
  expect(screen.getByRole("button", { name: en.stints.preparation.cancel })).toBeEnabled();
  await user.keyboard("{Escape}");
  expect(signal?.aborted).toBe(true);
  expect(trigger).toHaveFocus();
  await act(async () => controller.close());
});

test("a new preparation clears cached readiness, keeps phase metadata and resets it on source changes", async () => {
  const user = userEvent.setup();
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const send = async (value: unknown) =>
    act(async () => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(value)}\n`)));
  const cached = {
    ...codexProfile,
    availability: {
      available: true,
      selection: {
        source: "installed",
        reason: "compatible",
        executable: { path: "/old/codex", version: "0.163.0" },
        adapterVersion: "2.1.1",
      },
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url !== "/api/stints")
        return new Response(JSON.stringify(url === "/api/agents" ? { agents: [cached] } : brief));
      return new Response(
        new ReadableStream<Uint8Array>({
          start(value) {
            controller = value;
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }),
  );
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  expect(
    await screen.findByText(en.stints.preparation.states.ready, { exact: true }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Start$/ }));
  expect(
    screen.queryByText(en.stints.preparation.states.ready, { exact: true }),
  ).not.toBeInTheDocument();
  await send({
    type: "preparation",
    progress: {
      source: "installed",
      reason: "compatible",
      phase: "selected",
      executable: { path: "/new/codex", version: "0.164.0" },
      adapterVersion: "2.1.1",
    },
  });
  await user.click(screen.getByText(en.stints.preparation.details, { exact: true }));
  for (const phase of ["waiting", "installing", "verifying", "smoke", "ready"]) {
    await send({
      type: "preparation",
      progress: { phase },
    });
    expect(screen.getByText(/Codex 0.164.0 · adapter 2.1.1/)).toBeInTheDocument();
    expect(screen.getByText("/new/codex")).toBeVisible();
    expect(
      screen.queryByText(en.stints.preparation.states.ready, { exact: true }),
    ).not.toBeInTheDocument();
  }
  await send({
    type: "preparation",
    progress: {
      source: "bundled",
      reason: "handshake failed",
      phase: "selected",
      adapterVersion: "2.1.1",
      downloadBytes: 136113744,
    },
  });
  expect(screen.queryByText("/new/codex")).not.toBeInTheDocument();
  expect(screen.queryByText(/0.164.0/)).not.toBeInTheDocument();
  expect(screen.getByText(en.stints.preparation.bundledNotice(136))).toBeInTheDocument();
  await send({
    type: "availability",
    agent: "codex",
    availability: { available: true, selection: { source: "bundled", reason: "handshake failed" } },
  });
  expect(screen.getByText(en.stints.preparation.states.ready, { exact: true })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await act(async () => controller.close());
});

test.each([en, zhCN])(
  "an unchecked installed CLI has a pending source and a separate version label ($language)",
  async (t) => {
    const user = userEvent.setup();
    localStorage.setItem(languageStorageKey, t === en ? "en" : "zh-CN");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url === "/api/agents"
                ? {
                    agents: [
                      {
                        ...codexProfile,
                        availability: {
                          available: false,
                          canStart: true,
                          kind: "not-prepared",
                          selection: {
                            source: "pending",
                            reason: "unverified",
                            adapterVersion: "2.1.1",
                          },
                        },
                      },
                    ],
                  }
                : brief,
            ),
          ),
      ),
    );
    render(
      <LanguageProvider>
        <TicketBriefPreview item={item} ticket={ticket} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }));
    const helper = await screen.findByText(t.stints.notPreparedExplanation);
    expect(screen.queryByText(t.stints.chooseAgent)).not.toBeInTheDocument();
    await user.click(helper);
    expect(screen.getByText(t.stints.preparation.reasons.unverified)).toBeVisible();
    expect(
      screen.queryByText(`${t.stints.preparation.source}: ${t.stints.preparation.bundled}`),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(`${t.stints.preparation.version}: ${t.stints.preparation.unchecked}`),
    ).toBeInTheDocument();
    expect(screen.queryByText(t.stints.preparation.bundledSizePending)).not.toBeInTheDocument();
  },
);

test("retry retains the bundled selection version, size and executable until reselection", async () => {
  const user = userEvent.setup();
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const send = async (event: unknown) =>
    act(async () => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`)));
  const load = previewFetch();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url !== "/api/stints") return load(url);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(value) {
            controller = value;
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }),
  );
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  await user.click(await screen.findByRole("button", { name: "Start" }));
  await send({
    type: "preparation",
    progress: {
      source: "bundled",
      reason: "missing",
      phase: "selected",
      adapterVersion: "2.1.1",
      executable: { path: "/cache/codex", version: "0.159.3" },
      downloadBytes: 136113744,
    },
  });
  await send({
    type: "availability",
    agent: "codex",
    availability: { available: false, canStart: true, kind: "preparation-failed" },
  });
  await send({ type: "result", status: 503, body: { reason: "Timeout fixture" } });
  await act(async () => controller.close());
  await user.click(await screen.findByRole("button", { name: en.stints.preparation.retry }));
  expect(screen.getByText("Codex 0.159.3 · adapter 2.1.1")).toBeInTheDocument();
  expect(screen.getByText(en.stints.preparation.bundledNotice(136))).toBeInTheDocument();
  await send({ type: "preparation", progress: { phase: "waiting" } });
  expect(screen.getByText("Codex 0.159.3 · adapter 2.1.1")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await act(async () => controller.close());
});

test.each([
  ["en", "Start stint", "Model", "Experimental"],
  ["zh-CN", "开始 Stint", "模型", "实验性"],
])(
  "%s brief marks experimental agents in the selector and readiness",
  async (language, start, agentLabel, label) => {
    localStorage.setItem(languageStorageKey, language);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url === "/api/agents"
                ? {
                    agents: [
                      codexProfile,
                      ...[grokProfile, antigravityProfile].map((profile) => ({
                        ...profile,
                        availability: {
                          available: true,
                          selection: { source: "installed", reason: "native" },
                        },
                      })),
                    ],
                  }
                : brief,
            ),
          ),
      ),
    );
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <TicketBriefPreview item={item} ticket={ticket} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: start }));
    const picker = await screen.findByRole("button", { name: agentLabel });
    await user.click(picker);
    await user.click(screen.getByRole("button", { name: "Grok Build" }));
    expect(picker).not.toHaveTextContent("Grok Build");
    await user.click(screen.getByRole("option", { name: /Default model|默认模型/ }));
    expect(picker).toHaveTextContent("Grok Build");
    expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
    expect(
      screen.getByText(
        language === "en"
          ? "Uses your installed Grok Build and login."
          : "使用你已安装的 Grok Build 和登录状态。",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Antigravity CLI" }));
    await user.click(screen.getByRole("option", { name: /Default model|默认模型/ }));
    expect(picker).toHaveTextContent("Antigravity CLI");
    expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
    expect(
      screen.getByText(
        language === "en"
          ? "Uses your installed Antigravity CLI and login."
          : "使用你已安装的 Antigravity CLI 和登录状态。",
      ),
    ).toBeInTheDocument();
  },
);

test("Cancel closes the brief without starting and warning uses a callout", async () => {
  const fetch = previewFetch();
  vi.stubGlobal("fetch", fetch);
  const user = userEvent.setup();
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  const dialog = await screen.findByRole("dialog", { name: "Brief preview" });
  const callout = await within(dialog).findByRole("alert", { name: /warning/i });
  expect(callout).toHaveTextContent(/sandbox/i);
  await user.click(within(dialog).getByRole("button", { name: /^Cancel$/ }));
  expect(screen.queryByRole("dialog", { name: "Brief preview" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([url]) => url === "/api/stints")).toBe(false);
});

test("long brief starts collapsed and expands without truncating content", async () => {
  const user = userEvent.setup();
  const longText = "long-content-".repeat(100);
  vi.stubGlobal("fetch", previewFetch({ ...brief, prompt: longText }));
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  const sheet = within(screen.getByRole("dialog", { name: "Brief preview" }));
  const prompt = (await sheet.findByRole("heading", { name: "Full prompt" })).closest("details");
  expect(prompt).not.toHaveAttribute("open");
  const summary = prompt?.querySelector("summary");
  expect(summary).toBeTruthy();
  if (summary) await user.click(summary);
  expect(prompt).toHaveAttribute("open");
  expect(within(prompt as HTMLElement).getByText(longText)).toHaveClass("whitespace-pre-wrap");
  const reads = sheet
    .getByRole("heading", { name: `Reads ${brief.pointers.length} files` })
    .closest("details");
  expect(reads).not.toHaveAttribute("open");
});

test.each([en, zhCN])(
  "settings keep readiness beside the agent and show one helper ($language)",
  async (t) => {
    localStorage.setItem(languageStorageKey, t === en ? "en" : "zh-CN");
    vi.stubGlobal("fetch", previewFetch());
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <TicketBriefPreview item={item} ticket={ticket} />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }));
    const sheet = within(screen.getByRole("dialog", { name: t.stints.briefPreview }));
    const helper = await sheet.findByText(t.stints.notPreparedExplanation);
    const agent = sheet.getByRole("button", { name: t.stints.modelPicker.model });
    const badge = sheet.getByText(t.stints.preparation.states["not-prepared"], { exact: true });
    expect(agent.parentElement).toContainElement(badge);
    await user.click(agent);
    expect(screen.getByRole("button", { name: t.conversation.settingsPermission })).toBeVisible();
    expect(agent.closest(".grid")).not.toContainElement(helper);
    expect(sheet.queryByText(t.stints.chooseAgent)).not.toBeInTheDocument();
  },
);

test("a changed brief retains the handoff and changes sections even without a handoff", async () => {
  vi.stubGlobal("fetch", previewFetch({ ...brief, lastHandoff: null, changedPaths: [specPath] }));
  render(<TicketBriefPreview item={item} ticket={ticket} />);
  await userEvent.setup().click(screen.getByRole("button", { name: /^Start(?: .+)? stint$/ }));
  const sheet = within(screen.getByRole("dialog", { name: "Brief preview" }));
  expect(await sheet.findByRole("heading", { name: "Last handoff" })).toBeInTheDocument();
  expect(
    sheet.getByRole("heading", { name: "Changed since the last handoff" }),
  ).toBeInTheDocument();
  const changes = sheet
    .getByRole("heading", { name: "Changed since the last handoff" })
    .closest("section");
  expect(
    within(changes as HTMLElement).getByText(specPath, { selector: "code" }),
  ).toBeInTheDocument();
  expect(sheet.queryByText(en.stints.firstHandoff)).not.toBeInTheDocument();
});
