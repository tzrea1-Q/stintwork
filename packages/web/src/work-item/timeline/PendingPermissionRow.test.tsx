// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { PendingPermissionRow } from "./PendingPermissionRow";

const options = [
  { id: "no", label: "No", kind: "reject-once" },
  { id: "yes", label: "Yes", kind: "allow-once" },
  { id: "always", label: "Always allow", kind: "allow-always" },
  { id: "never", label: "Always reject", kind: "reject-always" },
];
const props = {
  kind: "command" as const,
  subject: "npm test",
  state: "waiting" as const,
  options,
  agent: "Codex",
  onAnswer: vi.fn(),
};

test("waiting actions and remaining options call their callbacks", async () => {
  const user = userEvent.setup();
  const onAnswer = vi.fn();
  const onDetails = vi.fn();
  render(<PendingPermissionRow {...props} onAnswer={onAnswer} onDetails={onDetails} />);
  expect(screen.getByText("npm test")).toHaveAttribute("title", "npm test");
  expect(screen.getByText("Waiting for approval")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Decline" }));
  await user.click(screen.getByRole("button", { name: "Approve" }));
  for (const label of ["Always allow", "Always reject", "Details"]) {
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitem", { name: label }));
  }
  expect(onAnswer.mock.calls).toEqual([["no"], ["yes"], ["always"], ["never"]]);
  expect(onDetails).toHaveBeenCalledOnce();
});

test("answering disables actions and failure restores them with an error", () => {
  const { rerender } = render(<PendingPermissionRow {...props} state="answering" />);
  expect(screen.getByText("Answering…")).toBeVisible();
  for (const button of screen.getAllByRole("button")) {
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  }
  rerender(<PendingPermissionRow {...props} state="failed" error="Failed" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Failed");
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
});
