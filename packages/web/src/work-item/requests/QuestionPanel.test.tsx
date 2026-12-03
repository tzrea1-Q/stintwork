// SPDX-License-Identifier: Apache-2.0
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { questionsFromSchema, type StintEvent } from "@stintwork/core";
import { QuestionPanel } from "./QuestionPanel";
import { PlanCard } from "./PlanCard";
import { recoveryPermission } from "../../recovery-test-fixtures";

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
  vi.restoreAllMocks();
  sessionStorage.clear();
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

test("question header collapses options while keeping decline reachable", async () => {
  const user = userEvent.setup();
  render(<QuestionPanel stintId="s" request={request} />);
  await user.click(screen.getByRole("button", { name: "Collapse question" }));
  expect(screen.queryByRole("radio", { name: /Brief/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Decline" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Expand question" }));
  expect(screen.getByRole("radio", { name: /Brief/ })).toBeVisible();
});
