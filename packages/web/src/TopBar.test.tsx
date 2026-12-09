// SPDX-License-Identifier: Apache-2.0
import { createMemoryRepoFiles, indexProject } from "@stintwork/core";
import { LazyMotion, domMax, MotionGlobalConfig } from "motion/react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { attentionSnapshot } from "./attention-test-fixtures";
import { Board } from "./Board";
import { en } from "./i18n/en";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { zhCN } from "./i18n/zh-CN";
import { TopBar } from "./TopBar";

const snapshot = indexProject(createMemoryRepoFiles({}), { name: "Project", branch: "main" });

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderTopBar(project = snapshot) {
  const onOpenPalette = vi.fn();
  const onOpenNeedsYou = vi.fn();
  return {
    ...render(
      <LanguageProvider>
        <TopBar
          snapshot={project}
          view="pipeline"
          onViewChange={() => {}}
          onOpenPalette={onOpenPalette}
          onOpenNeedsYou={onOpenNeedsYou}
        />
      </LanguageProvider>,
    ),
    onOpenPalette,
    onOpenNeedsYou,
  };
}

test.each([
  ["en", "Checked-out branch: main. Read-only; switch branches with git."],
  ["zh-CN", "当前检出的分支：main。只读，请用 git 切换分支。"],
] as const)("branch is described as read-only (%s)", async (language, description) => {
  localStorage.setItem(languageStorageKey, language);
  const user = userEvent.setup();
  renderTopBar();
  const chip = screen.getByText("Project").parentElement as HTMLElement;
  expect(chip.tagName).toBe("DIV");
  expect(chip).toHaveAttribute("title", `Project · ${description}`);
  expect(within(chip).getByText(description)).toHaveClass("sr-only");
  expect(within(chip).getByText("main")).toBeVisible();
  expect(within(chip).getByText("main")).toHaveAttribute("title", description);
  expect(chip.querySelector("svg.lucide-git-branch")).toHaveAttribute("aria-hidden", "true");
  expect(chip.querySelector("svg.lucide-git-branch")).toHaveClass("size-icon-sm", "shrink-0");
  expect(chip).toHaveClass("cursor-default");
  expect(chip).not.toHaveAttribute("tabindex");
  expect(chip).not.toHaveAttribute("role");
  chip.focus();
  expect(chip).not.toHaveFocus();
  await user.tab();
  expect(chip).not.toHaveFocus();
});

test.each(["en", "zh-CN"] as const)("no branch has no icon or description (%s)", (language) => {
  localStorage.setItem(languageStorageKey, language);
  renderTopBar({ ...snapshot, branch: undefined });
  const chip = screen.getByText("Project").parentElement as HTMLElement;
  expect(chip).toHaveAttribute("title", "Project");
  expect(chip.querySelector("svg")).not.toBeInTheDocument();
  expect(chip.querySelector(".sr-only")).not.toBeInTheDocument();
});

test.each(["en", "zh-CN"] as const)(
  "Settings persists keyboard and pointer language choices (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    const user = userEvent.setup();
    renderTopBar();
    const trigger = screen.getByRole("button", { name: t.topBar.settings });
    expect(screen.queryByRole("button", { name: t.topBar.language })).not.toBeInTheDocument();
    trigger.focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu", { name: t.topBar.settings });
    const current = within(menu).getByRole("menuitemradio", { name: t.topBar.languages[language] });
    await waitFor(() => expect(current).toHaveFocus());
    expect(current).toHaveAttribute("aria-checked", "true");
    expect(current).toHaveAttribute("lang", language);
    expect(current.querySelector("svg")).toBeInTheDocument();
    expect(within(menu).getByRole("group", { name: t.topBar.language })).toBeInTheDocument();
    const leave = new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body });
    Object.defineProperty(leave, "pointerType", { value: "mouse" });
    fireEvent(current, leave);
    await user.keyboard(language === "en" ? "{ArrowDown}" : "{ArrowUp}");
    const other = language === "en" ? "zh-CN" : "en";
    expect(
      within(menu).getByRole("menuitemradio", { name: t.topBar.languages[other] }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(document.documentElement.lang).toBe(other);
    expect(localStorage.getItem(languageStorageKey)).toBe(other);
    await user.click(trigger);
    await waitFor(() =>
      expect(
        within(
          screen.getByRole("group", { name: (other === "en" ? en : zhCN).topBar.language }),
        ).getByRole("menuitemradio", { checked: true }),
      ).toHaveFocus(),
    );
    await user.click(screen.getByRole("menuitemradio", { name: t.topBar.languages[language] }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(document.documentElement.lang).toBe(language);
    expect(localStorage.getItem(languageStorageKey)).toBe(language);
  },
);

test.each(["en", "zh-CN"] as const)(
  "Settings dismisses and opens project setup with focus return (%s)",
  async (language) => {
    localStorage.setItem(languageStorageKey, language);
    const t = language === "en" ? en : zhCN;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ checks: [], changes: [], warnings: [], skills: [] })),
      ),
    );
    const user = userEvent.setup();
    const { container } = renderTopBar();
    const trigger = screen.getByRole("button", { name: t.topBar.settings });
    expect(trigger).toHaveAccessibleDescription(t.topBar.setupIncomplete);
    expect(trigger.querySelector("[data-warning-dot]")).toBeInTheDocument();
    await user.click(trigger);
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    await screen.findByRole("menu");
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    for (const dismissal of ["escape", "outside", "close"]) {
      trigger.focus();
      await user.keyboard("{Enter}");
      const item = await screen.findByRole("menuitem", { name: new RegExp(t.topBar.projectSetup) });
      expect(item).toHaveTextContent("0/6");
      await user.keyboard("{End}");
      expect(item).toHaveFocus();
      await user.keyboard("{Enter}");
      const panel = await screen.findByRole("dialog", { name: t.planning.setup.title });
      expect(container).not.toContainElement(panel);
      expect(await within(panel).findByText(t.planning.setup.noChanges)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      if (dismissal === "escape") await user.keyboard("{Escape}");
      else if (dismissal === "outside") fireEvent.pointerDown(document.body);
      else await user.click(within(panel).getByRole("button", { name: t.planning.setup.close }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(trigger).toHaveFocus();
    }
  },
);

test("complete setup removes the warning description and keeps its count in Settings", async () => {
  const project = {
    ...snapshot,
    setup: {
      ...snapshot.setup,
      checks: snapshot.setup.checks.map((check) => ({
        ...check,
        ready: true,
        status: "ready" as const,
      })),
    },
  };
  const user = userEvent.setup();
  renderTopBar(project);
  const trigger = screen.getByRole("button", { name: "Settings" });
  expect(trigger).not.toHaveAttribute("aria-describedby");
  expect(trigger.querySelector("[data-warning-dot]")).not.toBeInTheDocument();
  await user.click(trigger);
  expect(await screen.findByRole("menuitem", { name: /Project setup/ })).toHaveTextContent("6/6");
});

test("only required setup changes show the warning dot", async () => {
  const checks = snapshot.setup.checks.map((check) => ({
    ...check,
    ready: true,
    status: "ready" as const,
  }));
  const project = {
    ...snapshot,
    setup: {
      ...snapshot.setup,
      checks: checks.map((check, index) =>
        index === 0 ? { ...check, ready: false, status: "needs-change" as const } : check,
      ),
    },
  };
  const user = userEvent.setup();
  renderTopBar(project);
  const trigger = screen.getByRole("button", { name: "Settings" });
  expect(trigger.querySelector("[data-warning-dot]")).toBeInTheDocument();
  await user.click(trigger);
  expect(await screen.findByRole("menuitem", { name: /Project setup/ })).toHaveTextContent("5/6");
});

test("optional incomplete checks do not show the setup warning", () => {
  const checks = snapshot.setup.checks.map((check) => ({
    ...check,
    ready: true,
    status: "ready" as const,
  }));
  const project = {
    ...snapshot,
    setup: {
      ...snapshot.setup,
      checks: checks.map((check, index) =>
        index === 2 ? { ...check, ready: false, status: "optional" as const } : check,
      ),
    },
  };
  renderTopBar(project);
  expect(
    screen.getByRole("button", { name: "Settings" }).querySelector("[data-warning-dot]"),
  ).not.toBeInTheDocument();
});

test("the top bar exposes only the three actions and announces warnings without adding them to the count", async () => {
  const user = userEvent.setup();
  const { onOpenPalette, onOpenNeedsYou } = renderTopBar({
    ...snapshot,
    warnings: [{ path: "spec.md", message: "Unreadable" }],
  });
  const header = screen.getByRole("banner");
  expect(
    within(header.querySelector(".top-actions") as HTMLElement).getAllByRole("button"),
  ).toHaveLength(3);
  expect(within(header).queryByRole("combobox")).not.toBeInTheDocument();
  const needsYou = within(header).getByRole("button", { name: "Needs you 0 · 1 warning" });
  expect(needsYou.querySelector("[data-warning-dot]")).toBeInTheDocument();
  expect(needsYou.textContent).toBe("");
  await user.click(needsYou);
  expect(onOpenNeedsYou).toHaveBeenCalledOnce();
  await user.click(within(header).getByRole("button", { name: "Open command palette" }));
  expect(onOpenPalette).toHaveBeenCalledOnce();
});

test("view navigation preserves URL parameters and restores history", async () => {
  window.history.replaceState({}, "", "/?milestone=m1&view=pipeline");
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  const nav = screen.getByRole("navigation", { name: en.viewNavigation.label });
  const overview = within(nav).getByRole("button", { name: en.viewNavigation.overview });
  const pipeline = within(nav).getByRole("button", { name: en.viewNavigation.pipeline });
  expect(pipeline).toHaveAttribute("aria-current", "page");
  overview.focus();
  await user.keyboard("{Enter}");
  expect(overview).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  expect(within(screen.getByRole("main")).getByText(en.board.empty)).toBeVisible();
  expect(window.location.search).toContain("milestone=m1");
  expect(window.location.search).toContain("view=overview");
  await user.click(pipeline);
  expect(pipeline).toHaveAttribute("aria-current", "page");
  expect(window.location.search).toContain("view=pipeline");
  window.history.back();
  await waitFor(() => expect(overview).toHaveAttribute("aria-current", "page"));
  window.history.forward();
  await waitFor(() => expect(pipeline).toHaveAttribute("aria-current", "page"));
  window.history.replaceState({}, "", "/");
});

test("Needs you displays a badge for attention items", () => {
  const project = attentionSnapshot();
  renderTopBar(project);
  const count = project.attentionItems.length;
  expect(count).toBeGreaterThan(0);
  const trigger = screen.getByRole("button", { name: new RegExp(`^Needs you ${count}`) });
  expect(trigger).toHaveTextContent(String(count));
});

test("roadmap draft survives back to Overview and forward to Pipeline", async () => {
  window.history.replaceState({}, "", "/?view=overview");
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  await user.click(
    within(screen.getByRole("navigation", { name: en.viewNavigation.label })).getByRole("button", {
      name: en.viewNavigation.pipeline,
    }),
  );
  await user.click(screen.getByRole("button", { name: en.planning.roadmap.title }));
  await user.click(screen.getByRole("button", { name: en.planning.roadmap.newMilestone }));
  const input = screen.getByRole("textbox", { name: en.planning.roadmap.newName });
  await user.type(input, "Draft milestone");
  window.history.back();
  await waitFor(() => expect(document.querySelector(".pipeline-main")).toHaveAttribute("hidden"));
  expect(input).toHaveValue("Draft milestone");
  window.history.forward();
  await waitFor(() =>
    expect(document.querySelector(".pipeline-main")).not.toHaveAttribute("hidden"),
  );
  expect(screen.getByRole("textbox", { name: en.planning.roadmap.newName })).toHaveValue(
    "Draft milestone",
  );
});

test("selecting a palette milestone from Overview shows Pipeline", async () => {
  window.history.replaceState({}, "", "/?view=overview");
  const project = {
    ...snapshot,
    milestones: [
      { id: "m1", name: "First milestone", status: "active" as const, workItemSlugs: [] },
    ],
  };
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <Board snapshot={project} />
    </LanguageProvider>,
  );
  await user.click(screen.getByRole("button", { name: en.topBar.openPalette }));
  await user.click(screen.getByRole("option", { name: "First milestone" }));
  expect(
    screen
      .getByRole("navigation", { name: en.viewNavigation.label })
      .querySelector('[aria-current="page"]'),
  ).toHaveTextContent(en.viewNavigation.pipeline);
  expect(screen.getByRole("combobox", { name: en.topBar.milestone })).toHaveTextContent(
    "First milestone",
  );
});

test("Overview shows connection status and last available error", () => {
  window.history.replaceState({}, "", "/?view=overview");
  render(
    <LanguageProvider>
      <Board snapshot={snapshot} connection="reconnecting" error="Connection lost." />
    </LanguageProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent(en.board.reconnecting);
  expect(screen.getByRole("alert")).toHaveTextContent(`Connection lost.${en.board.lastAvailable}`);
});

test("switching views moves focus to the selected navigation pill", async () => {
  window.history.replaceState({}, "", "/?view=overview");
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <Board snapshot={snapshot} />
    </LanguageProvider>,
  );
  const nav = screen.getByRole("navigation", { name: en.viewNavigation.label });
  const pipeline = within(nav).getByRole("button", { name: en.viewNavigation.pipeline });
  await user.click(pipeline);
  expect(pipeline).toHaveFocus();
  const overview = within(nav).getByRole("button", { name: en.viewNavigation.overview });
  await user.click(overview);
  expect(overview).toHaveFocus();
});

test("shows the wordmark and project identity and hides an empty badge", () => {
  renderTopBar();
  expect(screen.getByText("Stintwork")).toBeInTheDocument();
  expect(document.querySelector("svg[data-logo]")).toHaveAttribute("aria-hidden", "true");
  const project = screen.getByText("Project");
  expect(project).toBeInTheDocument();
  expect(project).not.toHaveClass("flex-[2_1_0%]");
  const branch = screen.getByText("main");
  expect(branch).toBeVisible();
  expect(branch).toHaveAttribute("data-truncate");
  expect(branch).toHaveAttribute("title", en.topBar.branchReadOnly("main"));
  expect(branch).not.toHaveClass("hidden");
  expect(branch).not.toHaveClass("flex-[1_1_0%]");
  expect(screen.getByRole("button", { name: /^Needs you 0/ })).not.toHaveTextContent("0");
});

test("navigation indicator belongs only to the current view", () => {
  const { container, rerender } = render(
    <LanguageProvider>
      <TopBar
        snapshot={snapshot}
        view="pipeline"
        onOpenPalette={() => {}}
        onOpenNeedsYou={() => {}}
      />
    </LanguageProvider>,
  );
  expect(
    screen.getByRole("button", { name: "Pipeline" }).querySelector('[data-slot="nav-indicator"]'),
  ).toBeInTheDocument();
  rerender(
    <LanguageProvider>
      <TopBar
        snapshot={snapshot}
        view="overview"
        onOpenPalette={() => {}}
        onOpenNeedsYou={() => {}}
      />
    </LanguageProvider>,
  );
  expect(container.querySelectorAll('[data-slot="nav-indicator"]')).toHaveLength(1);
  expect(
    screen.getByRole("button", { name: "Overview" }).querySelector('[data-slot="nav-indicator"]'),
  ).toBeInTheDocument();
});

test("only a rising needs you count marks the badge", () => {
  const one = attentionSnapshot(["one"]);
  const two = attentionSnapshot(["one", "two"]);
  const view = renderTopBar(one);
  const bar = (project: typeof one) => (
    <LanguageProvider>
      <TopBar snapshot={project} onOpenPalette={() => {}} onOpenNeedsYou={() => {}} />
    </LanguageProvider>
  );
  view.rerender(bar(two));
  expect(view.container.querySelector("[data-pop]")).toBeInTheDocument();
  view.rerender(bar(one));
  expect(view.container.querySelector("[data-pop]")).toBeNull();
});

test("the needs you badge springs up on a first arrival and a later rise", async () => {
  MotionGlobalConfig.skipAnimations = false;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const tree = (project: typeof snapshot) => (
    <LazyMotion features={domMax} strict>
      <LanguageProvider>
        <TopBar snapshot={project} onOpenPalette={() => {}} onOpenNeedsYou={() => {}} />
      </LanguageProvider>
    </LazyMotion>
  );
  try {
    const view = render(tree(attentionSnapshot([])));
    const one = attentionSnapshot(["one"]);
    const two = attentionSnapshot(["one", "two"]);
    view.rerender(tree(one));
    const badge = view.container.querySelector("[data-needs-you-badge]") as HTMLElement;
    const scale = () => Number(/scale\(([^)]+)\)/.exec(badge.style.transform)?.[1] ?? 1);
    await waitFor(() => expect(scale()).toBeGreaterThan(1.01), { interval: 10, timeout: 2000 });
    await waitFor(() => expect(scale()).toBeCloseTo(1, 2), { interval: 20, timeout: 3000 });
    view.rerender(tree(two));
    await waitFor(() => expect(scale()).toBeGreaterThan(1.01), { interval: 10, timeout: 2000 });
    await waitFor(() => expect(scale()).toBeCloseTo(1, 2), { interval: 20, timeout: 3000 });
  } finally {
    MotionGlobalConfig.skipAnimations = true;
  }
});

test.each([
  [7, "7"],
  [42, "42"],
  [150, "99+"],
])("badge fits %i items", (count, label) => {
  const item = attentionSnapshot().attentionItems[0];
  const { container } = renderTopBar({
    ...snapshot,
    attentionItems: Array.from({ length: count }, () => item),
  });
  expect(container.querySelector("[data-needs-you-badge]")).toHaveTextContent(label);
  const buttons = ["command-palette-trigger", "needs-you-trigger", "settings-trigger"].map(
    (id) => container.querySelector(`#${id}`)!,
  );
  for (const button of buttons) {
    expect(button).toHaveClass("border-border", "bg-card", "text-foreground", "rounded-full");
  }
});

test("project snapshots do not fan out close-stage preview requests", async () => {
  const source = attentionSnapshot();
  const item = source.workItems[0];
  const items = Array.from({ length: 50 }, (_, index) => ({
    ...item,
    slug: `candidate-${index}`,
    activeStint: null,
    stints: [],
  }));
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  const view = renderTopBar({ ...source, workItems: items });
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/close-stage"))).toHaveLength(
      0,
    ),
  );
  view.unmount();
});
