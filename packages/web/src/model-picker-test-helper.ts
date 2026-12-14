// SPDX-License-Identifier: Apache-2.0
import { screen, waitFor, type within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect } from "vitest";

type User = ReturnType<typeof userEvent.setup>;
type Scope = ReturnType<typeof within>;

export async function chooseAgent(user: User, sheet: Scope, name: string | RegExp) {
  await user.click(sheet.getByRole("button", { name: /^(Model|模型)$/ }));
  await user.click(await screen.findByRole("button", { name }));
  await user.click(await screen.findByRole("option", { name: /Default model|默认模型/ }));
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(
      screen.queryByRole("searchbox", { name: /^(Search models|搜索模型)$/ }),
    ).not.toBeInTheDocument(),
  );
}

export async function openPermissionMenu(user: User, sheet: Scope) {
  await user.click(sheet.getByRole("button", { name: /^(Permission level|权限级别)$/ }));
}

export async function choosePermission(user: User, sheet: Scope, name: string) {
  await openPermissionMenu(user, sheet);
  await user.click(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
}

export async function expectPermission(user: User, sheet: Scope, name: string) {
  await openPermissionMenu(user, sheet);
  expect(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
}
