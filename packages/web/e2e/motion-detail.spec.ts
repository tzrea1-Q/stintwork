// SPDX-License-Identifier: Apache-2.0
import { expect, type Page, test } from "@playwright/test";
import { spring, tween } from "../src/ui/motion";
import { motionBoardSnapshot } from "./motion-board.fixture";
import { sampleFrames, waitForRest } from "./support/frames";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page, "en");
});

test.use({ contextOptions: { reducedMotion: "no-preference", colorScheme: "light" } });

const indicator = '.work-item-drawer [data-slot="tabs-indicator"]';
const duration = spring.layout.visualDuration * 1000 * 3;

test("closing the conversation restores board position and focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { snapshot } = motionBoardSnapshot();
  snapshot.workItems = snapshot.workItems.slice(0, 6);
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (connection) =>
    connection.send(JSON.stringify(snapshot)),
  );
  await page.goto("/?view=pipeline");
  const card = page.locator('[data-work-item="motion-0"]');
  await expect(card).toBeVisible();
  await waitForRest(page, '[data-work-item="motion-0"]');
  const before = await card.boundingBox();
  await card.press("Enter");
  const conversation = page.getByRole("region", { name: "Conversation" });
  await expect(conversation).toBeVisible();
  await expect(page.locator(".pipeline-main")).toBeHidden();
  await page.getByRole("button", { name: "Close work item" }).click();
  await expect(page.locator(".work-item-drawer")).toHaveCount(0);
  await expect(card).toBeFocused();
  await waitForRest(page, '[data-work-item="motion-0"]');
  const after = await card.boundingBox();
  expect(
    before && after && Math.abs(before.x - after.x) <= 1 && Math.abs(before.y - after.y) <= 1,
  ).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openDetail(page: Page) {
  await page.addInitScript(() => localStorage.setItem("stintwork.language", "en"));
  const snapshot = await (await page.request.get("/api/project")).json();
  const item = snapshot.workItems.find((entry: { slug: string }) => entry.slug === "long-title");
  if (!item?.column) throw new Error("Missing shared fixture item or stage");
  await page.goto("/?view=pipeline");
  if ((page.viewportSize()?.width ?? 0) < 768)
    await page.locator(`#stage-tab-${item.column}`).click();
  await page.locator('.board-scroll [data-work-item="long-title"]').click();
  await expect(page.locator(".work-item-drawer")).toBeVisible();
  await waitForRest(page, ".work-item-drawer");
  await page
    .locator(".work-item-drawer")
    .getByRole("button", { name: "Work item details" })
    .click();
  await waitForRest(page, indicator);
}

async function movesBetween(page: Page, selector: string, action: () => Promise<void>) {
  await waitForRest(page, selector);
  const start = await page
    .locator(selector)
    .evaluate((element) => element.getBoundingClientRect().left);
  const samples = sampleFrames(page, selector, duration);
  await action();
  const frames = await samples;
  const end = frames.at(-1)?.left ?? start;
  expect(Math.abs(end - start)).toBeGreaterThan(1);
  expect(
    frames.some(
      ({ left }) => left > Math.min(start, end) + 0.5 && left < Math.max(start, end) - 0.5,
    ),
  ).toBe(true);
  return frames;
}

for (const width of [1440, 1024, 390]) {
  test(`detail tabs glide and retarget at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openDetail(page);
    const drawer = page.locator(".work-item-drawer");
    await movesBetween(page, indicator, () => drawer.getByRole("tab", { name: "Tickets" }).click());
    await drawer.getByRole("tab", { name: "Overview" }).click();
    await expect(drawer.getByRole("tab", { name: "Overview" })).toBeFocused();
    await movesBetween(page, indicator, () => page.keyboard.press("ArrowRight"));
    for (const name of ["Tickets", "Overview", "Stints", "Spec", "Tickets"]) {
      await drawer.getByRole("tab", { name }).click();
    }
    const selected = drawer.getByRole("tab", { name: "Tickets" });
    await expect(selected).toHaveAttribute("aria-selected", "true");
    await expect(drawer.getByRole("tabpanel")).toBeVisible();
    await expect
      .poll(async () => {
        const [tab, marker] = await Promise.all([
          selected.boundingBox(),
          page.locator(indicator).boundingBox(),
        ]);
        return tab && marker ? Math.abs(tab.x - marker.x) : Infinity;
      })
      // The line sits inside the trigger border, as the original ::after underline did.
      .toBeLessThanOrEqual(1.5);
  });
}

for (const width of [1440, 1024]) {
  test(`conversation and navigation remain bounded at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openDetail(page);
    const drawer = page.locator(".work-item-drawer");
    await expect(drawer.getByRole("tabpanel")).toBeVisible();
    const frames = await sampleFrames(page, ".work-item-drawer", duration);
    expect(frames.every(({ overflow }) => overflow <= 0)).toBe(true);
    await drawer.getByRole("button", { name: "Back to conversation" }).click();
    await expect(drawer.getByRole("region", { name: "Conversation" })).toBeVisible();
    await drawer.getByRole("button", { name: "Close work item" }).click();
    await expect(drawer).toHaveCount(0);
    await movesBetween(page, '[data-slot="nav-indicator"]', () =>
      page.getByRole("button", { name: "Overview", exact: true }).click(),
    );
  });

  test(`reduced motion removes detail movement at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDetail(page);
    const frames = await sampleFrames(page, ".work-item-drawer", tween.sheet.duration * 1000);
    expect(
      frames.every(
        ({ transform }) => transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)",
      ),
    ).toBe(true);
    const samples = sampleFrames(page, indicator, spring.selection.visualDuration * 1000 * 2);
    await page.locator(".work-item-drawer").getByRole("tab", { name: "Tickets" }).click();
    const positions = await samples;
    expect(new Set(positions.map(({ left }) => Math.round(left))).size).toBeLessThanOrEqual(2);
  });
}

test("conversation controls respond to presses after entry", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDetail(page);
  const drawer = page.locator(".work-item-drawer");
  await expect
    .poll(() => drawer.evaluate((element) => getComputedStyle(element).transform))
    .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  for (const name of ["Back to conversation", "Close work item"]) {
    const button = drawer.getByRole("button", { name });
    await button.evaluate((element) => element.setAttribute("data-motion-test", "detail-press"));
    const box = await button.boundingBox();
    if (!box) throw new Error(`Missing ${name} box`);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1440);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const frames = await sampleFrames(
      page,
      '[data-motion-test="detail-press"]',
      spring.press.visualDuration * 1000 * 2,
    );
    await page.mouse.move(box.x - box.width, box.y - box.height);
    await page.mouse.up();
    expect(
      frames.some(({ transform }) => {
        const scale = transform.match(/^matrix\(([^,]+)/)?.[1];
        return scale !== undefined && Number(scale) < 0.999;
      }),
    ).toBe(true);
    await button.evaluate((element) => element.removeAttribute("data-motion-test"));
  }
});
