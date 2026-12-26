// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { CheckRows, ChecksLine } from "./LatestChecks";
import { recoverySnapshot } from "./recovery-test-fixtures";

const commit = "a".repeat(40);
const result = (
  name: string,
  status: "passed" | "failed" | "running" | "pending" | "cancelled",
) => ({
  name,
  status,
  command: name,
  commit,
  durationMs: 100,
  outputExcerpt: status === "failed" ? "failure excerpt" : "",
});
const execution = {
  id: "checks",
  workItem: "recovery",
  commit,
  startedAt: "2026-10-26T10:00:00Z",
  endedAt: "2026-10-26T10:00:01Z" as string | null,
  results: [result("passed", "passed"), result("failed", "failed")],
};

test("checks start collapsed and open with failures first and excerpts", () => {
  const item = recoverySnapshot().workItems[0];
  item.headCommit = commit;
  render(<ChecksLine item={item} execution={execution} />);
  const row = screen.getByRole("button", { name: /Checks · 1 failed/ });
  expect(row).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("failure excerpt")).toBeNull();
  fireEvent.click(row);
  const entries = within(screen.getByRole("list", { name: "Latest checks" })).getAllByRole(
    "listitem",
  );
  expect(entries[0]).toHaveTextContent("failed");
  expect(entries[0]).toHaveTextContent("failure excerpt");
  expect(entries[1]).toHaveTextContent("passed");
});

test("shows running progress and outdated evidence", () => {
  const item = recoverySnapshot().workItems[0];
  item.headCommit = "b".repeat(40);
  item.evidenceChangedPaths = { [commit]: ["src/a.ts"] };
  render(
    <ChecksLine
      item={item}
      execution={{
        ...execution,
        endedAt: null,
        results: [result("done", "passed"), result("test", "running")],
      }}
    />,
  );
  expect(screen.getByRole("button", { name: /Checks · 1 of 2 · running test/ })).toHaveTextContent(
    "outdated",
  );
});

test.each(["en", "zh-CN"] as const)("summarizes terminal and running states in %s", (language) => {
  localStorage.setItem(languageStorageKey, language);
  const item = recoverySnapshot().workItems[0];
  item.headCommit = commit;
  const view = (
    statuses: ("passed" | "failed" | "cancelled" | "pending" | "running")[],
    endedAt: string | null,
  ) => (
    <LanguageProvider>
      <ChecksLine
        item={item}
        execution={{
          ...execution,
          endedAt,
          results: statuses.map((status, i) => result(i === 2 ? "test" : `check${i}`, status)),
        }}
      />
    </LanguageProvider>
  );
  const { rerender, container } = render(
    view(["passed", "passed", "cancelled", "cancelled", "cancelled"], execution.endedAt),
  );
  const button = () => screen.getByRole("button");
  expect(button()).toHaveTextContent(
    language === "en" ? "2 of 5 passed · 3 cancelled" : "2/5 项通过 · 3 项已取消",
  );
  expect(container.querySelector(".lucide-circle-minus")).toHaveAttribute("aria-hidden", "true");
  rerender(view(["passed", "failed", "cancelled"], execution.endedAt));
  expect(button()).toHaveTextContent(language === "en" ? "1 failed" : "1 项失败");
  expect(button()).not.toHaveTextContent(language === "en" ? "cancelled" : "已取消");
  const truncated = container.querySelector("[data-truncate]");
  expect(truncated?.getAttribute("title")).toContain(button().textContent);
  expect(container.querySelector(".lucide-circle-alert")).toHaveAttribute("aria-hidden", "true");
  rerender(view(["passed", "passed"], execution.endedAt));
  expect(button()).toHaveTextContent(language === "en" ? "2 of 2 passed" : "2/2 项通过");
  expect(container.querySelector(".lucide-circle-check-big, .lucide-circle-check")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  rerender(view(["passed", "passed", "running", "pending", "pending"], null));
  expect(button()).toHaveTextContent(
    language === "en" ? "2 of 5 · running test" : "已完成 2/5 项 · 正在运行 test",
  );
  rerender(view(["pending", "pending"], null));
  expect(button()).toHaveTextContent(language === "en" ? "0 of 2" : "已完成 0/2 项");
  expect(button()).not.toHaveTextContent(language === "en" ? "running" : "正在运行");
  localStorage.removeItem(languageStorageKey);
});

test.each(["en", "zh-CN"] as const)("shows not run counts and reasons in %s", (language) => {
  localStorage.setItem(languageStorageKey, language);
  const item = recoverySnapshot().workItems[0];
  item.headCommit = commit;
  const skipped = {
    ...result("lint", "pending"),
    status: "not-run" as const,
    notRun: "worktree-changed" as const,
    durationMs: 0,
  };
  const { unmount } = render(
    <LanguageProvider>
      <ChecksLine
        item={item}
        execution={{ ...execution, results: [result("test", "failed"), skipped] }}
      />
    </LanguageProvider>,
  );
  expect(screen.getByRole("button")).toHaveTextContent(
    language === "en" ? "1 failed · 1 not run" : "1 项失败 · 1 项未运行",
  );
  unmount();
  render(
    <LanguageProvider>
      <CheckRows item={item} rows={[{ command: skipped, result: skipped }]} />
    </LanguageProvider>,
  );
  expect(screen.getByRole("list")).toHaveTextContent(language === "en" ? "not run" : "未运行");
  expect(screen.getByRole("list")).toHaveTextContent(
    language === "en"
      ? "The code changed while the checks were running."
      : "检查运行期间代码发生了变化。",
  );
  localStorage.removeItem(languageStorageKey);
});

test.each(["en", "zh-CN"] as const)("shows a missing command in %s", (language) => {
  localStorage.setItem(languageStorageKey, language);
  const item = recoverySnapshot().workItems[0];
  const missing = {
    ...result("lint", "pending"),
    status: "not-run" as const,
    notRun: "command-missing" as const,
    missingCommand: "pnpm",
  };
  render(
    <LanguageProvider>
      <ChecksLine item={item} execution={{ ...execution, results: [missing] }} />
    </LanguageProvider>,
  );
  expect(screen.getByRole("button")).toHaveTextContent(
    language === "en" ? "1 not run" : "1 项未运行",
  );
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("list")).toHaveTextContent(
    language === "en"
      ? "Could not run: pnpm was not found. Install it, then run the checks again."
      : "无法运行：找不到 pnpm。请先安装，再重新运行检查。",
  );
  localStorage.removeItem(languageStorageKey);
});

test.each(["en", "zh-CN"] as const)("shows a start failure without a command in %s", (language) => {
  localStorage.setItem(languageStorageKey, language);
  const item = recoverySnapshot().workItems[0];
  const missing = {
    ...result("lint", "pending"),
    status: "not-run" as const,
    notRun: "command-missing" as const,
    outputExcerpt: "shell unavailable",
  };
  render(
    <LanguageProvider>
      <ChecksLine item={item} execution={{ ...execution, results: [missing] }} />
    </LanguageProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("list")).toHaveTextContent(
    language === "en"
      ? "Could not start this check. See its output for the reason."
      : "这项检查无法启动，原因见输出。",
  );
  expect(screen.getByRole("list")).toHaveTextContent("shell unavailable");
  localStorage.removeItem(languageStorageKey);
});

test.each(["en", "zh-CN"] as const)(
  "shows retry result and preserves pass counts in %s",
  (language) => {
    localStorage.setItem(languageStorageKey, language);
    const item = recoverySnapshot().workItems[0];
    item.headCommit = commit;
    const retry = {
      command: "retry",
      status: "passed" as const,
      durationMs: 30,
      firstDurationMs: 100,
      outputExcerpt: "retry output",
      outputLength: 12,
    };
    render(
      <LanguageProvider>
        <ChecksLine
          item={item}
          execution={{ ...execution, results: [{ ...result("test", "passed"), retry }] }}
        />
      </LanguageProvider>,
    );
    const line = screen.getByRole("button", {
      name: language === "en" ? /1 of 1 passed.*passed on retry/ : /1\/1 项通过.*重跑后通过/,
    });
    fireEvent.click(line);
    expect(
      screen.getByRole("list", { name: language === "en" ? "Latest checks" : "最新检查" }),
    ).toHaveTextContent(language === "en" ? "passed on retry" : "重跑后通过");
  },
);

test.each(["en", "zh-CN"] as const)("shows retrying and a second failure in %s", (language) => {
  localStorage.setItem(languageStorageKey, language);
  const item = recoverySnapshot().workItems[0];
  item.headCommit = commit;
  const retry = {
    command: "retry",
    status: "running" as const,
    durationMs: 0,
    firstDurationMs: 100,
    outputExcerpt: "",
    outputLength: 0,
  };
  const view = (status: "running" | "failed") => (
    <LanguageProvider>
      <ChecksLine
        item={item}
        execution={{
          ...execution,
          endedAt: status === "running" ? null : execution.endedAt,
          results: [{ ...result("test", status), retry: { ...retry, status } }],
        }}
      />
    </LanguageProvider>
  );
  const { rerender } = render(view("running"));
  expect(screen.getByRole("button")).toHaveTextContent(language === "en" ? "retrying" : "正在重跑");
  rerender(view("failed"));
  expect(screen.getByRole("button")).not.toHaveTextContent(
    language === "en" ? "retry failed too" : "重跑也失败了",
  );
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("list")).toHaveTextContent(
    language === "en" ? "retry failed too" : "重跑也失败了",
  );
});

test("translates the retry diagnostic and shows its command", () => {
  localStorage.setItem(languageStorageKey, "zh-CN");
  const item = recoverySnapshot().workItems[0];
  item.headCommit = commit;
  const retried = {
    ...result("Test", "failed"),
    retry: {
      command: "retry-only-tests",
      status: "failed" as const,
      durationMs: 10,
      firstDurationMs: 10,
      outputExcerpt: "retry failure\nCommand exited with status 2.",
      outputLength: 43,
    },
  };
  render(
    <LanguageProvider>
      <ChecksLine item={item} execution={{ ...execution, results: [retried] }} />
    </LanguageProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /检查/ }));
  expect(screen.getByRole("list")).toHaveTextContent("命令退出，状态码为 2。");
  fireEvent.click(screen.getByRole("button", { name: /命令及输出/ }));
  expect(screen.getByRole("list")).toHaveTextContent("retry-only-tests");
  localStorage.removeItem(languageStorageKey);
});
