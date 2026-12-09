// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { QuestionEntry, WorkEntry } from "./WorkEntry";

test("finished turns omit stale in-progress status", async () => {
  const user = (await import("@testing-library/user-event")).default.setup();
  render(
    <WorkEntry
      finished
      event={{
        type: "tool_call",
        toolCallId: "stale",
        title: "Inspect",
        kind: "execute",
        status: "in_progress",
      }}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Inspect" }));
  expect(screen.queryByText(/in progress/i)).toBeNull();
});

test("an unnamed stale tool uses a completed label", () => {
  render(
    <WorkEntry
      finished
      event={{ type: "tool_call", toolCallId: "unknown", kind: "other", status: "in_progress" }}
    />,
  );
  expect(screen.queryByText("Working…")).toBeNull();
  expect(screen.getByRole("button", { name: "other" })).toBeVisible();
});

test("shows command output and status in a keyboard disclosure", () => {
  render(
    <WorkEntry
      event={{
        type: "tool_call",
        toolCallId: "1",
        kind: "execute",
        command: "npm test",
        status: "failed",
        output: "failure output",
      }}
    />,
  );
  const summary = screen.getByText("npm test", { selector: "span" }).closest("summary");
  expect(summary).not.toBeNull();
  expect(summary).toHaveClass("min-h-(--conversation-row-height)", "focus-visible:outline-2");
  expect(summary).not.toHaveClass("py-0.5");
  summary?.focus();
  expect(summary).toHaveFocus();
  fireEvent.click(summary as HTMLElement);
  expect(screen.getByText("failure output")).toBeVisible();
  expect(screen.getByText(/failed/)).toBeVisible();
});

test("shows file content and thought text on expansion", () => {
  render(
    <>
      <WorkEntry
        event={{
          type: "file_edit",
          toolCallId: "1",
          path: "/repo/file.ts",
          oldText: "before",
          newText: "after",
        }}
        worktreePath="/repo"
      />
      <WorkEntry event={{ type: "thought", id: "2", text: "A thought. More detail." }} />
    </>,
  );
  fireEvent.click(screen.getByText("file.ts"));
  expect(screen.getByText(/before/)).toBeVisible();
  fireEvent.click(screen.getByText("A thought. More detail.", { selector: "span" }));
  expect(screen.getByText("A thought. More detail.", { selector: "p" })).toBeVisible();
});

test("reports changed line counts without counting unchanged lines", () => {
  render(
    <WorkEntry
      event={{
        type: "file_edit",
        toolCallId: "edit",
        path: "a.ts",
        oldText: "same\nold\n",
        newText: "same\nnew\nextra\n",
      }}
    />,
  );
  expect(screen.getByRole("group", { name: "2 additions, 1 deletions" })).toBeVisible();
});

test("keyboard opens and closes details with reduced motion", async () => {
  const { setMotion } = await import("../../appearance");
  const userEvent = (await import("@testing-library/user-event")).default;
  setMotion("reduced");
  try {
    render(
      <WorkEntry
        event={{ type: "tool_call", toolCallId: "c", title: "Inspect", output: "output" }}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Inspect" });
    trigger.focus();
    await userEvent.setup().keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("output")).toBeVisible();
    await userEvent.setup().keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  } finally {
    setMotion("system");
  }
});

test.each(["read", "edit", "search", "delete", "move", "fetch", "other"])(
  "retains %s tool details",
  async (kind) => {
    const userEvent = (await import("@testing-library/user-event")).default;
    render(
      <WorkEntry
        event={{
          type: "tool_call",
          toolCallId: "tool",
          kind,
          title: `Tool ${kind}`,
          status: "failed",
          locations: [{ path: "file.ts", line: 7 }],
          content: [{ type: "text", text: "content" }],
          output: "raw output",
        }}
      />,
    );
    const trigger = screen.getByRole("button");
    await userEvent.setup().click(trigger);
    expect(screen.getByText(/file.ts:7/)).toBeVisible();
    expect(screen.getByText("content")).toBeVisible();
    expect(screen.getByText("raw output")).toBeVisible();
    expect(screen.getByText(/failed/)).toBeVisible();
  },
);

test("waiting question retains its text and exposes the complete truncated label", () => {
  const message = `Please choose ${"a long answer ".repeat(30).trimEnd()}`;
  render(
    <QuestionEntry
      waiting
      event={{ type: "question_request", requestId: "q", message, questions: [], schema: {} }}
    />,
  );
  const text = screen.getByTitle(`Waiting for your answer · ${message}`);
  expect(text).toHaveAttribute("data-truncate");
  expect(text).toHaveAttribute("title", `Waiting for your answer · ${message}`);
});
