// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import type { ProjectSnapshot } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogSnapshot, gate } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { richClock, richSnapshot } from "./rich.fixture";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  test(`balanced empty and busy stages 1440px ${language}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(
      (choice) => localStorage.setItem("stintwork.language", choice),
      language,
    );
    const snapshot = structuredClone(richSnapshot);
    const item = snapshot.workItems.find((entry) => entry.column && !entry.merged);
    if (!item) throw new Error("Missing staged item");
    snapshot.workItems = Array.from({ length: 12 }, (_, index) => ({
      ...structuredClone(item),
      slug: `busy-${index}`,
      activeStint: null,
    }));
    await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
    await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
    await page.goto("/?view=pipeline");
    const rails = page.locator('.stage-column[data-layout="rail"]');
    await expect(rails).toHaveCount(5);
    for (const rail of await rails.all())
      expect((await rail.boundingBox())?.width).toBeLessThanOrEqual(80);
    const busy = page.locator('.stage-column[data-layout="grid"]');
    await expect(busy).toHaveCount(1);
    const positions = await busy
      .locator(".work-item")
      .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().x));
    expect(new Set(positions).size).toBeGreaterThanOrEqual(2);
  });
  for (const width of [1440, 1024, 768, 390, 360]) {
    test(`sticky stage headers and page width ${width}px ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (choice) => localStorage.setItem("stintwork.language", choice),
        language,
      );
      const snapshot = structuredClone(richSnapshot);
      const item = snapshot.workItems[3];
      snapshot.workItems.push(
        ...Array.from({ length: 16 }, (_, index) => ({
          ...structuredClone(item),
          slug: `extra-${index}`,
        })),
      );
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto("/?view=pipeline");
      const scroller = page.locator(".board-scroll");
      await expect(scroller.locator(".stage-header")).toHaveCount(width < 768 ? 1 : 6);
      const bottoms = await scroller
        .locator(".stage-header")
        .evaluateAll((headers) => headers.map((header) => header.getBoundingClientRect().bottom));
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
      if (width < 1024) {
        await expect(scroller.locator('.stage-column[data-layout="grid"]')).toHaveCount(0);
      }
      if (width < 768) {
        const widths = await scroller
          .locator('.stage-column:not([data-layout="rail"])')
          .evaluateAll((columns) => columns.map((column) => column.getBoundingClientRect().width));
        expect(widths.length).toBeGreaterThan(0);
        for (const columnWidth of widths) expect(columnWidth).toBeLessThanOrEqual(width - 32);
      }
      if (width < 768 && item.column) await page.locator(`#stage-tab-${item.column}`).click();
      const verticalScroller = scroller;
      await verticalScroller.evaluate((element) => {
        element.scrollTop = 700;
      });
      await expect.poll(() => verticalScroller.evaluate((element) => element.scrollTop)).toBe(700);
      const top = await verticalScroller.evaluate((element) => element.getBoundingClientRect().top);
      for (const header of await scroller.locator(".stage-header").all()) {
        await header.scrollIntoViewIfNeeded();
        const box = await header.boundingBox();
        if (!box) throw new Error("Missing stage header bounds");
        expect(Math.abs(box.y - top)).toBeLessThanOrEqual(1);
        expect(
          await header.evaluate((element) => {
            const chip = element.querySelector("[data-stage-icon]");
            if (!chip) return false;
            const rect = chip.getBoundingClientRect();
            const hit = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            return !!hit && element.contains(hit);
          }),
        ).toBe(true);
      }
      if (width >= 768) await expect(scroller).toHaveAttribute("data-scrolled", "true");
      await assertLayout(page);
    });
  }
  for (const width of [1440, 1024, 768, 390, 360]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`rich pipeline ${width}px ${language} ${colorScheme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.clock.setFixedTime(new Date(richClock));
        await page.addInitScript(
          (choice) => localStorage.setItem("stintwork.language", choice),
          language,
        );
        await page.route("**/api/project", (route) => route.fulfill({ json: richSnapshot }));
        await page.routeWebSocket("**/api/live", (socket) =>
          socket.send(JSON.stringify(richSnapshot)),
        );
        await page.goto("/?view=pipeline");
        if (width < 768) {
          await expect(page.getByRole("tablist", { name: t.board.stages })).toBeVisible();
          await expect(page.locator(".stage-board .stage-column")).toHaveCount(1);
          const cards = page.locator(".stage-board .work-item");
          expect(await cards.count()).toBeGreaterThan(0);
          for (const card of await cards.all()) await expect(card).toBeVisible();
        }
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("rich-pipeline.png"), fullPage: true });
      });
      if (width === 1440) {
        test(`rich detail gate is visible without scrolling ${language} ${colorScheme}`, async ({
          page,
        }, info) => {
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ colorScheme });
          await page.clock.setFixedTime(new Date(richClock));
          await page.addInitScript(
            (choice) => localStorage.setItem("stintwork.language", choice),
            language,
          );
          await page.route("**/api/project", (route) => route.fulfill({ json: richSnapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(richSnapshot)),
          );
          await page.goto("/?view=pipeline&item=rich-implement");
          const panel = page.locator(".work-item-drawer");
          await panel.getByRole("button", { name: t.conversation.details }).click();
          const gateTitle = t.stints.gate(language === "en" ? "Implement" : "实现");
          const gate = panel.getByRole("region", { name: gateTitle });
          await expect(gate).toBeVisible();
          const viewport = await panel
            .locator('[role="tabpanel"][data-state="active"]')
            .boundingBox();
          for (const element of [
            gate.getByRole("heading", { name: gateTitle, level: 3 }),
            gate.getByRole("list").first().getByRole("listitem").first(),
          ]) {
            await expect(element).toBeVisible();
            const bounds = await element.boundingBox();
            expect(
              bounds &&
                viewport &&
                bounds.y >= viewport.y &&
                bounds.y + bounds.height <= viewport.y + viewport.height,
            ).toBeTruthy();
          }
          expect(
            await panel
              .locator('[role="tabpanel"][data-state="active"]')
              .evaluate((el) => el.scrollTop),
          ).toBe(0);
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("rich-detail.png"), fullPage: true });
        });
      }
      test(`board ${width}px ${language} ${colorScheme}`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (choice) => localStorage.setItem("stintwork.language", choice),
          language,
        );
        const externalRequests: string[] = [];
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (url.hostname !== "127.0.0.1") {
            externalRequests.push(url.href);
            await route.abort();
          } else await route.fallback();
        });
        const response = await page.request.get("/api/project");
        expect(response.ok()).toBe(true);
        const snapshot: ProjectSnapshot = await response.json();
        snapshot.milestones = [
          {
            id: "first",
            name: "Browser milestone 浏览器里程碑",
            status: "active",
            workItemSlugs: ["long-title"],
          },
          {
            id: "next",
            name: "Next milestone 下个里程碑",
            status: "planned",
            workItemSlugs: ["short-title", "chinese-title"],
          },
        ];
        const inferred = snapshot.workItems.find((item) => item.inferred);
        if (inferred && !inferred.stints.length)
          inferred.stints = [structuredClone(richSnapshot.workItems[0].stints[0])];
        for (const item of snapshot.workItems)
          item.milestone = item.slug === "long-title" ? "first" : "next";
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto("/?view=pipeline");
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        if (width < 768) {
          const column = snapshot.workItems.find((item) => item.slug === "long-title")?.column;
          if (column) await page.locator(`#stage-tab-${column}`).click();
        }
        await expect(page.locator('.board-scroll [data-work-item="long-title"]')).toBeAttached();
        if (width < 768) {
          const column = snapshot.workItems.find((item) => item.slug === "chinese-title")?.column;
          if (column) await page.locator(`#stage-tab-${column}`).click();
        }
        await expect(page.locator('.board-scroll [data-work-item="chinese-title"]')).toHaveText(
          /^这是一个只有中文/,
        );
        const board = page.locator(".board-scroll");
        await expect(board).toBeVisible();
        const label = await page.locator(".board-milestone-label").boundingBox();
        const stats = await page.locator(".board-stats").boundingBox();
        const context = await page.locator(".board-toolbar-context").boundingBox();
        const actions = await page.locator(".board-toolbar-actions").boundingBox();
        const buttons = await page.locator(".board-toolbar-actions > button").all();
        const roadmap = await buttons[0].boundingBox();
        const create = await buttons[1].boundingBox();
        if (!label || !stats || !context || !actions || !roadmap || !create)
          throw new Error("Board toolbar groups and actions must be visible");
        expect(Math.abs(roadmap.y - create.y)).toBeLessThanOrEqual(1);
        if (width < 768) {
          const toolbar = await page.locator(".board-toolbar").boundingBox();
          const gap = await page
            .locator(".board-toolbar")
            .evaluate((el) => parseFloat(getComputedStyle(el).rowGap));
          const padding = await page
            .locator(".board-toolbar")
            .evaluate(
              (el) =>
                parseFloat(getComputedStyle(el).paddingTop) +
                parseFloat(getComputedStyle(el).paddingBottom),
            );
          const first = await page
            .locator(".board-toolbar-context [role=combobox]")
            .first()
            .boundingBox();
          if (!toolbar || !first) throw new Error("Missing toolbar bounds");
          expect(toolbar.height - padding).toBeLessThanOrEqual(2 * first.height + gap + 1);
        }
        const stages = page.locator(".board-scroll");
        await expect(
          page
            .locator(".board-toolbar")
            .getByRole("combobox", { name: t.topBar.milestone, exact: true }),
        ).toBeVisible();
        await expect(
          page
            .locator(".board-toolbar")
            .getByRole("combobox", { name: t.pipelineBoard.workflow, exact: true }),
        ).toBeVisible();
        const dimensions = await stages.evaluate((element) => ({
          scroller: element.getBoundingClientRect().width,
          viewport: document.documentElement.clientWidth,
        }));
        expect(dimensions.scroller).toBeLessThanOrEqual(dimensions.viewport);
        const columns = stages.locator(".stage-column");
        await expect(columns.locator(".stage-header .count")).toHaveCount(width < 768 ? 1 : 6);
        expect(
          await page
            .locator(".stage-board *")
            .evaluateAll((nodes) =>
              nodes.every((node) => getComputedStyle(node).writingMode === "horizontal-tb"),
            ),
        ).toBe(true);
        const strip = page.locator(".board-scroll");
        if (width < 768) {
          await expect(page.getByRole("tablist", { name: t.board.stages })).toBeVisible();
          await expect(columns).toHaveCount(1);
        } else {
          const overflow = await strip.evaluate((el) => el.scrollWidth > el.clientWidth);
          if (overflow) {
            await expect(page.locator(".stage-navigation")).toBeVisible();
            await expect(strip).toHaveAttribute("data-fade-right", "true");
            await page.locator(".stage-navigation button").last().click();
            await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
            await page.locator(".stage-navigation button").first().click();
            await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBe(0);
          } else {
            await expect(page.locator(".stage-navigation")).toBeHidden();
            await expect(strip).toHaveAttribute("data-fade-left", "false");
            await expect(strip).toHaveAttribute("data-fade-right", "false");
          }
        }
        await assertLayout(page, { region: ".pipeline-main" });
        const inference = page.getByRole("button", { name: new RegExp(t.card.inferred) }).first();
        if (width < 768) {
          for (const tab of await page
            .getByRole("tablist", { name: t.board.stages })
            .getByRole("tab")
            .all()) {
            if (await inference.count()) break;
            await tab.click();
          }
        }
        await inference.hover();
        const description = page.getByRole("tooltip");
        await expect(description).toContainText(t.card.inference);
        const tooltip = page
          .locator("[data-radix-popper-content-wrapper]")
          .filter({ has: description });
        await assertLayout(page, { region: ".pipeline-main" });
        await tooltip.screenshot({ path: testInfo.outputPath("inferred-tooltip.png") });
        await page.mouse.move(0, 0, { steps: 10 });
        await expect(description).toBeHidden();
        await stages.evaluate((element) => {
          element.scrollLeft = 0;
        });
        expect(externalRequests).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath("board.png"), fullPage: true });

        const firstMilestone = snapshot.milestones[0];
        if (!firstMilestone) throw new Error("The board fixture needs a milestone");
        const picker = page
          .locator(".board-toolbar")
          .getByRole("combobox", { name: t.topBar.milestone });
        await expect(picker).toContainText(t.board.allMilestones);
        const url = page.url();
        await picker.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("listbox")).toHaveAttribute("data-state", "open");
        await page.getByRole("option", { name: firstMilestone.name, exact: true }).click();
        await expect(picker).toBeFocused();
        await expect(picker.locator("[data-truncate]")).toHaveAttribute(
          "title",
          firstMilestone.name,
        );
        for (const item of snapshot.workItems.filter(
          (entry) => entry.milestone !== firstMilestone.id,
        ))
          await expect(page.locator(`.board-scroll [data-work-item="${item.slug}"]`)).toHaveCount(
            0,
          );
        expect(page.url()).toBe(url);
        await assertLayout(page, { region: ".pipeline-main" });
        await page.screenshot({
          path: testInfo.outputPath("board-milestone-filtered.png"),
          fullPage: true,
        });
        await picker.click();
        await expect(page.getByRole("listbox")).toHaveAttribute("data-state", "open");
        await page.getByRole("option", { name: t.board.allMilestones, exact: true }).click();
        await expect(picker).toBeFocused();
        await expect(picker).toContainText(t.board.allMilestones);
        await page.keyboard.press("Control+k");
        const palette = page.getByRole("dialog", { name: t.planning.palette.title });
        await expect(palette).toHaveAttribute("data-state", "open");
        await expect(palette.getByRole("combobox")).toBeFocused();
        await palette.getByRole("option", { name: firstMilestone.name, exact: true }).click();
        await expect(palette).not.toBeVisible();
        await expect(picker).toContainText(firstMilestone.name);
      });

      test(`board states ${width}px ${language} ${colorScheme}`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (choice) => localStorage.setItem("stintwork.language", choice),
          language,
        );
        const request = gate();
        const connected = gate();
        let snapshot: ProjectSnapshot = { ...dialogSnapshot, workItems: [], attentionItems: [] };
        let publish = () => {};
        await page.routeWebSocket("**/api/live", (socket) => {
          publish = () => socket.send(JSON.stringify(snapshot));
          connected.release();
        });
        await page.route("**/api/project", async (route) => {
          await request.ready;
          await route.fulfill({ status: 503 });
        });
        await page.goto("/?view=pipeline");
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        await expect(page.getByRole("status")).toHaveText(t.connection.reading);
        await assertLayout(page);
        await page.screenshot({ path: testInfo.outputPath("board-loading.png"), fullPage: true });
        request.release();
        await expect(page.getByRole("status")).toHaveText(t.connection.unavailable);
        await expect(page.getByRole("alert")).toHaveText(t.connection.errors.requestFailed(503));
        await assertLayout(page);
        await page.screenshot({ path: testInfo.outputPath("board-error.png"), fullPage: true });
        await connected.ready;
        publish();
        await expect(page.getByRole("heading", { name: t.board.empty, exact: true })).toBeVisible();
        await expect(page.getByRole("alert")).toHaveCount(0);
        await expect(
          page
            .locator(".board-toolbar-actions")
            .getByRole("button", { name: t.board.createWorkItem, exact: true }),
        ).toBeInViewport();
        await assertLayout(page);
        await page.screenshot({ path: testInfo.outputPath("board-empty.png"), fullPage: true });
        snapshot = dialogSnapshot;
        publish();
        const milestone = page
          .locator(".board-toolbar")
          .getByRole("combobox", { name: t.topBar.milestone });
        await milestone.click();
        const options = page.getByRole("listbox");
        await expect(options).toHaveAttribute("data-state", "open");
        await assertLayout(page, { region: '[role="listbox"]' });
        await options.screenshot({ path: testInfo.outputPath("board-milestone-open.png") });
        await options.getByRole("option", { name: "Next milestone", exact: true }).click();
        await expect(milestone).toBeFocused();
        await expect(page.getByText(t.board.emptyMilestone, { exact: true })).toBeVisible();
        await expect(page.locator(".stage-column")).toHaveCount(width < 768 ? 1 : 6);
        await expect(page.locator("[data-work-item]")).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({
          path: testInfo.outputPath("board-empty-milestone.png"),
          fullPage: true,
        });
      });
    }
  }
}
