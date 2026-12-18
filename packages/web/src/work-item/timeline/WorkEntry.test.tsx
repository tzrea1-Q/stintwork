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
  expect(screen.getByRole("region", { name: "Code block" })).toHaveTextContent("failure output");
  expect(screen.getByRole("region", { name: "Code block" })).toHaveAttribute("tabindex", "0");
  expect(summary?.querySelector("svg.text-destructive")).toBeInTheDocument();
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
    expect(trigger.querySelector("svg.text-destructive")).toBeInTheDocument();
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

const codexRequest: Extract<import("@stintwork/core").StintEvent, { type: "question_request" }> = {
  type: "question_request",
  requestId: "layout",
  message: "Codex needs your input to continue.",
  schema: {},
  questions: [
    {
      id: "layout",
      title: "Which layout should the panel use?",
      prompt: "Q1 Layout",
      options: [
        {
          value: "Two columns (Recommended)",
          label: "Two columns (Recommended)",
          description: "A layout",
        },
      ],
      multiSelect: false,
      allowOther: true,
      required: true,
    },
    {
      id: "layout_note",
      title: "Additional answer or note",
      prompt: "",
      options: [],
      multiSelect: false,
      allowOther: true,
      required: false,
    },
  ],
};

test.each([
  [{ layout: "Two columns (Recommended)" }, false],
  [{ layout: "Two columns (Recommended)", layout_note: "Use a narrow panel" }, true],
  [{ layout: "Two columns (Recommended)", layout_note: "" }, false],
])("answered question shows its questions and filled answers", async (answers, hasNote) => {
  const { default: userEvent } = await import("@testing-library/user-event");
  render(
    <QuestionEntry
      request={codexRequest}
      event={{ type: "question_answer", requestId: "layout", outcome: "accept", answers }}
    />,
  );
  const row = screen.getByRole("button", { name: /Which layout should the panel use/ });
  expect(row).toHaveTextContent("Two columns");
  expect(row).not.toHaveTextContent("Recommended");
  expect(row).not.toHaveTextContent("Codex needs");
  expect(row).not.toHaveTextContent("Additional answer or note");
  if (hasNote) expect(row).toHaveTextContent("Two columns · Use a narrow panel");
  await userEvent.click(row);
  expect(screen.getAllByText("Which layout should the panel use?").length).toBeGreaterThan(0);
  expect(screen.queryByText("Use a narrow panel") !== null).toBe(hasNote);
  expect(screen.queryByText("Additional answer or note")).not.toBeInTheDocument();
  if (hasNote) {
    const answer = screen.getByText("Two columns", { selector: "p" });
    const note = screen.getByText("Use a narrow panel", { selector: "p" });
    expect(answer.parentElement).toBe(note.parentElement);
    expect(answer.nextElementSibling).toBe(note);
  }
});

test.each([
  ["decline", "Declined"],
  ["cancel", "Cancelled"],
  ["expired", "expired"],
] as const)("%s retains the question heading", (outcome, result) => {
  render(
    <QuestionEntry
      request={codexRequest}
      event={{ type: "question_answer", requestId: "layout", outcome, answers: {} }}
    />,
  );
  expect(screen.getByText("Which layout should the panel use?")).toBeVisible();
  expect(screen.getByText(new RegExp(result, "i"))).toBeVisible();
});

test("an orphaned note has a localized fallback heading", async () => {
  const { default: userEvent } = await import("@testing-library/user-event");
  render(
    <QuestionEntry
      request={codexRequest}
      event={{
        type: "question_answer",
        requestId: "layout",
        outcome: "accept",
        answers: { missing_note: "A note" },
      }}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: /Which layout/ }));
  expect(screen.getByText("Additional answer or note")).toBeVisible();
  expect(screen.getByText("A note", { selector: "p" })).toBeVisible();
});

test("running commands show their program and retain full command only in details", () => {
  render(
    <WorkEntry
      live
      event={{
        type: "tool_call",
        toolCallId: "private-id",
        kind: "execute",
        command: "npm test --watch",
        status: "in_progress",
        output: "result",
      }}
    />,
  );
  const row = screen.getByRole("button", { name: "npm test --watch" });
  expect(row.querySelector("[data-truncate]")).toHaveAttribute("title", "Running npm");
  expect(row.querySelector("svg:last-child")).toHaveClass("shrink-0");
  expect(screen.queryByText("npm test --watch")).toBeNull();
  fireEvent.click(row);
  expect(screen.getByText("npm test --watch")).toBeVisible();
  expect(screen.getByText("result")).toBeVisible();
  expect(screen.queryByText(/private-id/)).toBeNull();
});

test("expanded work shows its timestamp before the chevron", () => {
  render(
    <WorkEntry
      event={{
        type: "tool_call",
        toolCallId: "c",
        command: "echo hi",
        kind: "execute",
        at: "2026-01-01T10:00:00Z",
      }}
    />,
  );
  const row = screen.getByRole("button", { name: "echo hi" });
  expect(row.querySelector("time")).toBeNull();
  fireEvent.click(row);
  expect(row.querySelector("time")).toHaveAttribute("datetime", "2026-01-01T10:00:00Z");
  expect(row.querySelector("time")?.nextElementSibling?.tagName.toLowerCase()).toBe("svg");
});
