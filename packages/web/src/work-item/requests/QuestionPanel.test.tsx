// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { questionsFromSchema, type StintEvent } from "@stintwork/core";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";
import { recoveryPermission } from "../../recovery-test-fixtures";
import { LanguageProvider, languageStorageKey } from "../../i18n/language";

const schema = {
  type: "object",
  required: ["choice", "multiple"],
  properties: {
    choice: {
      type: "string",
      title: "Format",
      description: "Choose a format",
      oneOf: [
        { const: "brief", title: "Brief (Recommended)", description: "A short response" },
        { const: "long", title: "Long" },
      ],
      _meta: { codex: { isOther: true } },
    },
    choice_note: { type: "string" },
    multiple: { type: "array", title: "Extras", items: { enum: ["A", "B"] } },
  },
};
const request: Extract<StintEvent, { type: "question_request" }> = {
  type: "question_request",
  requestId: "q",
  message: "Input",
  schema,
  questions: questionsFromSchema(schema),
};
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.removeItem(languageStorageKey);
});

test.each([
  ["en", "clarify", "Write the documents as planned?"],
  ["en", "implement", "Start implementing as planned?"],
  ["zh-CN", "clarify", "按计划写入文档？"],
  ["zh-CN", "implement", "按计划开始实施？"],
] as const)("plan wording disclosure in %s %s", async (language, stage, title) => {
  localStorage.setItem(languageStorageKey, language);
  const user = userEvent.setup();
  const permission = {
    ...recoveryPermission("live"),
    title: "Implement this plan?",
    kind: "switch_mode",
    options: [
      { optionId: "implement_plan", name: "Yes, implement this plan", kind: "allow_once" as const },
    ],
  };
  render(
    <LanguageProvider>
      <PlanCard stintId="s" request={permission} stage={{ name: stage, column: stage }} />
    </LanguageProvider>,
  );
  expect(screen.getByText(title)).toBeVisible();
  expect(screen.getByText("Implement this plan?")).not.toBeVisible();
  await user.click(screen.getByText(language === "en" ? "Agent's wording" : "智能体原文"));
  expect(screen.getByText("Implement this plan?")).toBeVisible();
  expect(screen.getByText("Yes, implement this plan")).toBeVisible();
});

const threeSchema = {
  type: "object",
  required: ["first", "second", "third"],
  properties: {
    first: { type: "string", title: "First", enum: ["A", "B"] },
    second: { type: "string", title: "Second", enum: ["C", "D"] },
    third: { type: "string", title: "Third", enum: ["E", "F"] },
  },
};
const three = { ...request, schema: threeSchema, questions: questionsFromSchema(threeSchema) };
const tick = (ms = 200) => act(() => vi.advanceTimersByTime(ms));

test("single choices advance after 200 ms and the last sends all answers once", () => {
  vi.useFakeTimers();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  render(<QuestionPanel stintId="s" request={three} />);
  fireEvent.click(screen.getByRole("radio", { name: "A" }));
  expect(screen.getByRole("radio", { name: "A" })).toBeChecked();
  tick(199);
  expect(screen.getByText("Question 1 of 3")).toBeVisible();
  tick(1);
  fireEvent.click(screen.getByRole("radio", { name: "C" }));
  tick();
  fireEvent.click(screen.getByRole("radio", { name: "E" }));
  tick();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    answers: { first: "A", second: "C", third: "E" },
  });
  tick(1000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("rechoosing restarts the timer, and choosing after going back advances again", () => {
  vi.useFakeTimers();
  render(<QuestionPanel stintId="s" request={three} />);
  fireEvent.click(screen.getByRole("radio", { name: "A" }));
  tick(150);
  fireEvent.click(screen.getByRole("radio", { name: "B" }));
  tick(199);
  expect(screen.getByText("Question 1 of 3")).toBeVisible();
  tick(1);
  fireEvent.click(screen.getByRole("button", { name: "Previous question" }));
  expect(screen.getByRole("radio", { name: "B" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "B" }));
  tick();
  expect(screen.getByText("Question 2 of 3")).toBeVisible();
});

test("Other, free text, multi-select and radio arrow movement do not advance", () => {
  vi.useFakeTimers();
  render(<QuestionPanel stintId="s" request={request} />);
  const first = screen.getByRole("radio", { name: /Brief/ });
  fireEvent.keyDown(first, { key: "ArrowRight" });
  fireEvent.click(screen.getByRole("radio", { name: "Long" }), { detail: 0 });
  fireEvent.keyUp(screen.getByRole("radio", { name: "Long" }), { key: "ArrowRight" });
  tick(300);
  expect(screen.getByText("Question 1 of 2")).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Type your answer" }), {
    target: { value: "Text" },
  });
  tick(300);
  expect(screen.getByText("Question 1 of 2")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Next question" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "A" }));
  tick(300);
  expect(screen.getByText("Question 2 of 2")).toBeVisible();
});

test("pending or unmounted panels cancel scheduled advances", () => {
  vi.useFakeTimers();
  const fetcher = vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
  const view = render(<QuestionPanel stintId="s" request={three} />);
  fireEvent.click(screen.getByRole("radio", { name: "A" }));
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  tick(300);
  expect(screen.getByText("Question 1 of 3")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
  const second = render(<QuestionPanel stintId="other" request={three} />);
  fireEvent.click(screen.getByRole("radio", { name: "A" }));
  second.unmount();
  tick(300);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("last choice does not submit when an earlier answer violates the form schema", () => {
  vi.useFakeTimers();
  const invalid = {
    ...threeSchema,
    properties: {
      ...threeSchema.properties,
      first: { type: "string", title: "First", minLength: 4 },
    },
  };
  const fetcher = vi.spyOn(globalThis, "fetch");
  render(
    <QuestionPanel
      stintId="s"
      request={{ ...request, schema: invalid, questions: questionsFromSchema(invalid) }}
    />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Type your answer" }), {
    target: { value: "no" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Next question" }));
  fireEvent.click(screen.getByRole("radio", { name: "C" }));
  tick();
  fireEvent.click(screen.getByRole("radio", { name: "E" }));
  tick();
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
});

test("digit shortcuts and Enter advance single choices", () => {
  vi.useFakeTimers();
  render(<QuestionPanel stintId="s" request={three} />);
  fireEvent.keyDown(window, { key: "1" });
  tick();
  fireEvent.keyDown(screen.getByRole("radio", { name: "D" }), { key: "Enter" });
  tick();
  expect(screen.getByText("Question 3 of 3")).toBeVisible();
});

test("Space on a radio advances", async () => {
  const user = userEvent.setup();
  render(<QuestionPanel stintId="s" request={three} />);
  screen.getByRole("radio", { name: "A" }).focus();
  await user.keyboard(" ");
  expect(screen.getByRole("radio", { name: "A" })).toBeChecked();
  await waitFor(() => expect(screen.getByText("Question 2 of 3")).toBeVisible());
});

test("selects by number, navigates multi-select questions and submits once", async () => {
  const user = userEvent.setup();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  render(<QuestionPanel stintId="s" request={request} />);
  expect(screen.getByText("Question 1 of 2")).toBeVisible();
  expect(screen.getByText("Brief (Recommended)", { exact: true })).toBeVisible();
  expect(screen.getByRole("radio", { name: "Brief (Recommended)" })).toHaveAccessibleDescription(
    "A short response",
  );
  await user.keyboard("1");
  expect(screen.getByRole("radio", { name: /Brief/ })).toBeChecked();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("Question 2 of 2")).toBeVisible();
  await user.click(screen.getByRole("checkbox", { name: /A/ }));
  await user.click(screen.getByRole("checkbox", { name: /B/ }));
  await user.click(screen.getByRole("button", { name: "Submit" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    answers: { choice: "brief", multiple: ["A", "B"] },
  });
  expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
});

test("preserves Other text across navigation and can decline", async () => {
  const user = userEvent.setup();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  render(<QuestionPanel stintId="s" request={request} />);
  await user.click(screen.getByRole("radio", { name: "Other" }));
  await user.type(screen.getByRole("textbox", { name: "Type your answer" }), "Custom");
  await user.click(screen.getByRole("button", { name: "Next question" }));
  await user.click(screen.getByRole("button", { name: "Previous question" }));
  expect(screen.getByRole("textbox", { name: "Type your answer" })).toHaveValue("Custom");
  await user.click(screen.getByRole("button", { name: "Decline" }));
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ decline: true });
});

test("plan revision sends the text and implement is only sent once", async () => {
  const user = userEvent.setup();
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  const permission = {
    ...recoveryPermission("live"),
    kind: "switch_mode",
    details: JSON.stringify({ rawInput: { plan: "# Proposed\nMake changes" } }),
    options: [
      { optionId: "implement_plan", name: "Implement", kind: "allow_once" as const },
      { optionId: "revise_plan", name: "Revise", kind: "reject_once" as const },
    ],
  };
  const view = render(<PlanCard stintId="s" request={permission} />);
  expect(screen.getByText("Make changes")).toBeVisible();
  await user.type(screen.getByRole("textbox"), "Change it");
  await user.click(screen.getByRole("button", { name: "Revise" }));
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
    action: "revise",
    text: "Change it",
  });
  view.unmount();
  render(<PlanCard stintId="s" request={permission} />);
  await user.click(screen.getByRole("button", { name: "Implement" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({ action: "implement" });
  expect(screen.getByRole("button", { name: "Implement" })).toBeDisabled();
});

test("a reconnecting plan cannot be answered until its permission is renewed", () => {
  const permission = {
    ...recoveryPermission(),
    kind: "switch_mode",
    options: [{ optionId: "implement_plan", name: "Implement", kind: "allow_once" as const }],
  };
  render(<PlanCard stintId="s" request={permission} />);
  expect(screen.getByRole("button", { name: "Implement" })).toBeDisabled();
  expect(screen.getByText(/reconnect/i)).toBeVisible();
});

test.each([
  ["Clarify", "clarify", "Write the documents"],
  ["Spec", "spec", "Write the documents"],
  ["Tickets", "tickets", "Write the documents"],
  ["Implement", "implement", "Implement"],
])("plan approval describes the %s stage", (name, column, label) => {
  const permission = {
    ...recoveryPermission("live"),
    kind: "switch_mode",
    options: [
      { optionId: "implement_plan", name: "Yes, implement this plan", kind: "allow_once" as const },
    ],
  };
  render(<PlanCard stintId="s" request={permission} stage={{ name, column }} />);
  expect(screen.getByRole("button", { name: label })).toBeVisible();
  expect(screen.getByText("Yes, implement this plan")).not.toBeVisible();
  if (column !== "implement")
    expect(
      screen.getByText(new RegExp(`${name}:.*nothing is implemented or merged`)),
    ).toBeVisible();
});

test("question header collapses options while keeping decline reachable", async () => {
  const user = userEvent.setup();
  render(<QuestionPanel stintId="s" request={request} />);
  await user.click(screen.getByRole("button", { name: "Collapse question" }));
  expect(screen.queryByRole("radio", { name: /Brief/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Decline" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Expand question" }));
  expect(screen.getByRole("radio", { name: /Brief/ })).toBeVisible();
});
