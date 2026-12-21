// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { assertLayout } from "./layout-check";

export async function assertShipLayout(
  page: Page,
  card: Locator,
  primaryName: string,
  menuName: string,
  info: TestInfo,
) {
  const primary = card.getByRole("button", { name: primaryName, exact: true });
  const menu = card.getByRole("button", { name: menuName, exact: true });
  const actions = card.locator("[data-request-actions]");
  const [a, b, edge] = await Promise.all([
    primary.boundingBox(),
    menu.boundingBox(),
    actions.boundingBox(),
  ]);
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(edge).not.toBeNull();
  if (!a || !b || !edge) throw new Error("Ship controls have no layout");
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.height - b.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.x + a.width - b.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.x + b.width - edge.x - edge.width)).toBeLessThanOrEqual(1);
  const contentFits = await primary.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = Array.from(range.getClientRects()).filter((rect) => rect.width && rect.height);
    return (
      element.scrollWidth <= element.clientWidth &&
      lines.every((rect) => Math.abs(rect.top - lines[0].top) <= 1)
    );
  });
  expect(contentFits).toBe(true);
  await assertLayout(page);
  await page.screenshot({ path: info.outputPath("ship-split-closed.png") });
  await menu.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await assertLayout(page);
  await page.screenshot({ path: info.outputPath("ship-split-open.png") });
}
