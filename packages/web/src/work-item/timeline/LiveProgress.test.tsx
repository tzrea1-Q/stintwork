// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { setMotion } from "../../appearance";
import { LiveWork, WorkingRow } from "./LiveProgress";
import { deriveTimelineRows } from "./rows";

afterEach(() => {
  vi.useRealTimers();
  setMotion("system");
});

test("live activity follows tool changes and remains visible in reduced motion", () => {
  const thought = { type: "thought" as const, id: "t", text: "Inspecting files" };
  const command = {
    type: "tool_call" as const,
    toolCallId: "c",
    kind: "execute",
    title: "pnpm test",
    status: "in_progress" as const,
  };
  const view = render(<LiveWork events={[thought, command]} renderEvent={() => null} />);
  expect(screen.getByText("pnpm test")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "pnpm test · Working…" }).querySelectorAll("[title]"),
  ).toHaveLength(1);
  expect(view.container.querySelector("[data-live-activity]")).toHaveAttribute(
    "title",
    "pnpm test",
  );
  expect(screen.queryByText("Inspecting files")).toBeNull();
  setMotion("reduced");
  expect(document.documentElement.dataset.motion).toBe("reduced");
  view.rerender(
    <LiveWork
      events={[
        thought,
        command,
        { ...command, toolCallId: "d", kind: "read", title: "Read README" },
      ]}
      renderEvent={() => null}
    />,
  );
  expect(screen.getByText("Read README")).toBeVisible();
  expect(screen.queryByText("pnpm test")).toBeNull();
});

test("working elapsed time ticks and finished replay has no live rows", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:10Z"));
  const view = render(<WorkingRow startedAt="2026-01-01T00:00:00Z" />);
  expect(screen.getByText("Working for 10s")).toBeVisible();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByText("Working for 12s")).toBeVisible();
  view.unmount();
  const events = [{ type: "tool_call" as const, toolCallId: "c", title: "test", kind: "execute" }];
  expect(
    deriveTimelineRows({ events, status: "running", waiting: false, finishing: false }).map(
      (row) => row.kind,
    ),
  ).toEqual(["working", "work-live"]);
  expect(
    JSON.stringify(
      deriveTimelineRows({ events, status: "finished", waiting: false, finishing: false }),
    ),
  ).not.toMatch(/work-live|working/);
});

test("live work disclosure opens and closes its entries", () => {
  render(
    <LiveWork
      events={[{ type: "tool_call", toolCallId: "c", title: "Command" }]}
      renderEvent={() => (
        <button key="details" type="button">
          Command
        </button>
      )}
    />,
  );
  const summary = screen.getByRole("button", { name: "Command · Working…" });
  expect(summary).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(summary);
  expect(summary).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("button", { name: "Command" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Command · Working…" })).toBe(summary);
  fireEvent.click(summary);
  expect(screen.queryByRole("button", { name: "Command" })).toBeNull();
});

test("shimmer pauses outside the viewport and when the document is hidden", () => {
  let notify: IntersectionObserverCallback | undefined;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        notify = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const view = render(
    <LiveWork events={[{ type: "thought", id: "t", text: "Inspect" }]} renderEvent={() => null} />,
  );
  const activity = view.container.querySelector<HTMLElement>("[data-live-activity]");
  if (!activity || !notify) throw new Error("Missing observed activity");
  act(() =>
    notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver),
  );
  expect(activity.style.getPropertyValue("--visible-animation-state")).toBe("running");
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(activity.style.getPropertyValue("--visible-animation-state")).toBe("paused");
  visibility.mockRestore();
  view.unmount();
  expect(disconnect).toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test("live labels use the current command and worktree-relative file locations", async () => {
  const { liveWorkEntryLabel } = await import("./summary");
  const { en } = await import("../../i18n/en");
  const { zhCN } = await import("../../i18n/zh-CN");
  expect(
    liveWorkEntryLabel(
      { type: "tool_call", toolCallId: "c", kind: "execute", title: "pnpm test" },
      "/work/repo",
      en,
    ),
  ).toBe("pnpm test");
  expect(
    liveWorkEntryLabel(
      {
        type: "tool_call",
        toolCallId: "r",
        kind: "read",
        title: "Read file",
        locations: [{ path: "/work/repo/src/app.ts" }],
      },
      "/work/repo",
      en,
    ),
  ).toBe("Reading src/app.ts");
  expect(
    liveWorkEntryLabel(
      { type: "file_edit", toolCallId: "e", path: "/work/repo/src/app.ts" },
      "/work/repo",
      zhCN,
    ),
  ).toBe("src/app.ts");
  expect(
    liveWorkEntryLabel(
      { type: "file_edit", toolCallId: "e", path: "/work/repository/a" },
      "/work/repo",
      en,
    ),
  ).toBe("/work/repository/a");
});
