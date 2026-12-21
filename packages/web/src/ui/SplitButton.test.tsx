// SPDX-License-Identifier: Apache-2.0
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SplitButton } from "./SplitButton";

test("primary and keyboard menu actions stay independent and Escape returns focus", async () => {
  const primary = vi.fn();
  const local = vi.fn();
  const user = userEvent.setup();
  render(
    <SplitButton
      label="Create"
      onClick={primary}
      menuLabel="More"
      items={[{ label: "Local", onClick: local }]}
    />,
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(primary).toHaveBeenCalledOnce();
  await user.tab();
  await user.keyboard("{ArrowDown}");
  expect(await screen.findByRole("menuitem", { name: "Local" })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("button", { name: "More" })).toHaveFocus());
  await user.keyboard("{Enter}{Enter}");
  expect(local).toHaveBeenCalledOnce();
});

test("busy disables both parts", () => {
  render(<SplitButton label="Working" onClick={() => {}} menuLabel="More" busy items={[]} />);
  expect(screen.getByRole("button", { name: "Working" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "More" })).toBeDisabled();
});

test.each(["{Enter}", " ", "{ArrowDown}"])(
  "opens with %s and restores focus on Escape",
  async (key) => {
    const user = userEvent.setup();
    render(
      <SplitButton
        label="Create"
        onClick={() => {}}
        menuLabel="More"
        items={[{ label: "Local", onClick: () => {} }]}
      />,
    );
    await user.tab();
    expect(screen.getByRole("button", { name: "Create" })).toHaveFocus();
    await user.tab();
    const trigger = screen.getByRole("button", { name: "More" });
    expect(trigger).toHaveFocus();
    await user.keyboard(key);
    expect(await screen.findByRole("menuitem", { name: "Local" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
);
