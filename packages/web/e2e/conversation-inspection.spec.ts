// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogDiff, dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  for (const width of [1440, 1180, 1179, 1024, 768, 390]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`inspection ${width} ${language} ${colorScheme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route(`**/api/work-items/${item.slug}/diff`, (route) =>
          route.fulfill({ json: dialogDiff }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const trigger = page.getByRole("button", { name: t.stints.moreActions });
        const openInspection = async () => {
          await trigger.click();
          await page.getByRole("menuitem", { name: t.conversation.inspect }).click();
        };
        await openInspection();
        const panel =
          width < 1180
            ? page.getByRole("dialog", { name: t.conversation.inspect })
            : page.getByRole("complementary", { name: t.conversation.inspect });
        await expect(panel.getByRole("tab", { name: t.detailTabs.spec })).toBeVisible();
        if (width < 1180) {
          const triggerBounds = await trigger.boundingBox();
          const panelBounds = await panel.boundingBox();
          expect(panelBounds?.y).toBeGreaterThanOrEqual(
            (triggerBounds?.y ?? 0) + (triggerBounds?.height ?? 0),
          );
          await panel.getByRole("button", { name: t.conversation.closePanel }).click();
          await expect(panel).toBeHidden();
          await expect(trigger).toBeFocused();
          await openInspection();
          await expect(panel).toBeVisible();
        }
        await expect(panel.getByRole("tab")).toHaveCount(3);
        await panel.getByRole("tab", { name: t.detailTabs.tickets }).click();
        await panel.getByRole("tab", { name: t.conversation.diff }).click();
        await expect(panel.getByTitle(dialogDiff.headCommit)).toBeVisible();
        await expect(panel.locator(".review-file-header code")).toHaveAttribute(
          "title",
          dialogDiff.files[0].path,
        );
        if (width >= 1024) {
          const conversation = await page
            .locator("section")
            .filter({
              has: page.getByRole("heading", { name: t.conversation.title, includeHidden: true }),
            })
            .boundingBox();
          expect(conversation?.width).toBeGreaterThanOrEqual(560);
        }
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("inspection.png") });
        await panel.getByRole("button", { name: t.conversation.closePanel }).click();
        await expect(trigger).toBeFocused();
      });
    }
  }
}

test("inspection follows the selected work item when an earlier diff finishes late", async ({
  page,
}) => {
  const { createMemoryRepoFiles, indexProject } = await import("@stintwork/core");
  const files = createMemoryRepoFiles({
    ".scratch/first/spec.md": "# First spec\n\nFirst content",
    ".scratch/first/issues/01-first.md":
      "# 01 — First ticket\n\nStatus: ready-for-agent\nBlocked by: none\n\nFirst ticket content",
    ".scratch/second/spec.md": "# Second spec\n\nSecond content",
    ".scratch/second/issues/01-second.md":
      "# 01 — Second ticket\n\nStatus: ready-for-agent\nBlocked by: none\n\nSecond ticket content",
  });
  const snapshot = indexProject(files, { name: "Inspection fixture" });
  const first = snapshot.workItems.find((item) => item.slug === "first");
  const second = snapshot.workItems.find((item) => item.slug === "second");
  if (!first || !second) throw new Error("Missing work items");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const reading = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  await page.route("**/api/work-items/*/diff", async (route) => {
    const isFirst = route.request().url().includes("/first/");
    if (isFirst) {
      started();
      await pending;
    }
    await route
      .fulfill({ json: { ...dialogDiff, headCommit: (isFirst ? "d" : "e").repeat(40) } })
      .catch(() => {});
  });
  await page.goto("/?view=pipeline&item=first");
  await page.getByRole("button", { name: en.stints.moreActions }).click();
  await page.getByRole("menuitem", { name: en.conversation.inspect }).click();
  await page.getByRole("tab", { name: en.conversation.diff }).click();
  await reading;
  await page.getByRole("button", { name: en.stints.closeWorkItem }).click();
  await page.locator('[data-work-item="second"]').click();
  await page.getByRole("button", { name: en.stints.moreActions }).click();
  await page.getByRole("menuitem", { name: en.conversation.inspect }).click();
  await expect(page.getByText("Second content")).toBeVisible();
  await page.getByRole("tab", { name: en.detailTabs.tickets }).click();
  await page.getByRole("button", { name: /Second ticket/ }).click();
  await expect(page.getByText("Second ticket content")).toBeVisible();
  await page.getByRole("tab", { name: en.conversation.diff }).click();
  await expect(page.getByTitle("e".repeat(40))).toBeVisible();
  release();
  await expect(page.getByTitle("d".repeat(40))).toHaveCount(0);
});
