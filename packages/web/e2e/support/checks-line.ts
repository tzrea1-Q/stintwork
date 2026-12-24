// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator } from "@playwright/test";

/** The collapsed or opened checks row in the conversation or in one review round. */
export function checksLine(container: Locator) {
  return container
    .getByRole("button")
    .filter({ has: container.page().locator("[data-checks-line]") })
    .last();
}

export async function openChecksLine(container: Locator, listName: string) {
  const row = checksLine(container);
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  const list = container.getByRole("list", { name: listName, exact: true }).last();
  await expect(list).toBeVisible();
  return list;
}
