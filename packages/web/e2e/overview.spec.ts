// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import type { ProjectSnapshot } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { overviewData } from "../src/overview-data";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogReview, dialogSnapshot, gate } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { assertOverviewCards } from "./overview-checks";
import { richClock, richSnapshot } from "./rich.fixture";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  for (const width of [1440, 1024, 768, 390, 360]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`rich overview ${width}px ${language} ${colorScheme}`, async ({ page }, info) => {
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
        await page.goto("/?view=overview");
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
        const next = page.locator('[data-slot="card"]').filter({ hasText: t.overview.next });
        await expect(
          next.getByRole("heading", { name: richSnapshot.workItems[3].title }),
        ).toBeVisible();
        await expect(page.getByText(/(Elapsed 30 min|已运行 30 分钟)/)).toBeVisible();
        const stacks = page.locator("[data-overview-column]");
        await expect(stacks).toHaveCount(width >= 1280 ? 3 : width >= 769 ? 2 : 1);
        const cards = stacks.locator(':scope > [data-slot="card"]');
        expect(await cards.count()).toBeGreaterThan(0);
        for (const card of await cards.all()) {
          await expect(card.locator(':scope > [data-slot="card-header"]')).toHaveCount(1);
          expect(await card.getAttribute("class")).not.toContain("min-h-");
        }
        if (width === 1440) {
          const firstCard = await cards.first().boundingBox();
          const logo = await page.locator(".top-project > span").first().boundingBox();
          expect(firstCard && logo && Math.abs(firstCard.x - logo.x)).toBeLessThanOrEqual(1);
        }
        await assertLayout(page);
        await assertOverviewCards(page);
        await page.screenshot({ path: info.outputPath("rich-overview.png"), fullPage: true });
      });
      test(`Overview ${width}px ${language} ${colorScheme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (choice) => localStorage.setItem("stintwork.language", choice),
          language,
        );
        const response = await page.request.get("/api/project");
        const snapshot: ProjectSnapshot = await response.json();
        const item = snapshot.workItems[0];
        snapshot.milestones = [
          {
            id: "overview",
            name: "Overview milestone",
            status: "active",
            workItemSlugs: [item.slug],
          },
          { id: "shipped", name: "Shipped milestone", status: "shipped", workItemSlugs: [] },
        ];
        item.milestone = "overview";
        delete item.merged;
        item.activeStint = null;
        item.stints = [];
        item.tickets = [];
        snapshot.attentionItems = [];
        let current = snapshot;
        await page.route("**/api/project", (route) => route.fulfill({ json: current }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(current)));
        await page.goto("/");
        const overview = page.getByRole("main");
        await expect(overview.getByRole("status")).toHaveText(t.board.live);
        const featured = overviewData(snapshot).featured;
        if (!featured) throw new Error("Missing featured milestone");
        const milestoneCard = overview.locator('[data-slot="card"]').filter({
          has: page.getByRole("heading", { name: featured.milestone.name, exact: true }),
        });
        await expect(milestoneCard.getByText(t.overview.eyebrows.milestones)).toBeVisible();
        await expect(
          milestoneCard.getByRole("heading", { name: featured.milestone.name, exact: true }),
        ).toBeVisible();
        await expect(
          overview.getByRole("heading", { name: t.overview.stages, exact: true }),
        ).toBeVisible();
        await expect(
          overview.getByRole("heading", { name: item.title, exact: true }),
        ).toBeVisible();
        const disclosure = overview.getByRole("button", {
          name: `1 ${t.overview.shippedMilestone}`,
        });
        await disclosure.focus();
        await page.keyboard.press("Enter");
        await expect(
          overview.getByRole("button", { name: "Shipped milestone", exact: true }),
        ).toBeVisible();
        await assertLayout(page);
        await assertOverviewCards(page);
        await page.screenshot({ path: info.outputPath("overview.png"), fullPage: true });
        await overview
          .locator('[data-slot="card"]')
          .filter({ hasText: t.overview.next })
          .getByRole("button", { name: t.overview.open })
          .click();
        await expect(page).toHaveURL(/view=pipeline/);
        await expect(page.getByRole("main", { name: item.title })).toBeVisible();
        current = { ...snapshot, workItems: [], milestones: [], attentionItems: [] };
        await page.goto("/");
        await expect(overview.getByText(t.board.empty)).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("overview-empty.png"), fullPage: true });
      });
      test(`Overview states ${width}px ${language} ${colorScheme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (choice) => localStorage.setItem("stintwork.language", choice),
          language,
        );
        const request = gate();
        const connected = gate();
        const snapshot = structuredClone(dialogSnapshot);
        const base = snapshot.workItems[0];
        const columns = ["clarify", "spec", "tickets", "implement", "review", "ship"] as const;
        snapshot.workItems = columns.map((column, index) => ({
          ...structuredClone(base),
          slug: `overview-${column}`,
          title: `Long work item ${column} 工作项标题 ${"内容很长 ".repeat(12)}`,
          column,
          stage: snapshot.workflows[base.workflow].stages.find((stage) => stage.column === column)
            ?.id,
          milestone: index < 3 ? "active" : "planned",
          activeStint: null,
          stints: [],
          tickets: [],
        }));
        const running = snapshot.workItems[1];
        running.activeStint = { ...recoveryStint(), workItem: running.slug, stage: "spec" };
        running.stints = [{ ...dialogReview, workItem: running.slug }];
        const stale = snapshot.workItems[3];
        const github: NonNullable<ProjectSnapshot["workItems"][number]["github"]> = {
          repository: "example/repo",
          repositoryId: "repo",
          issueId: "issue",
          number: 1,
          url: "https://example.com/issue/1",
          complete: true,
          ticketsStale: true,
        };
        stale.github = github;
        const milestoneName = `Active milestone 里程碑 ${"long name ".repeat(12)}`;
        snapshot.milestones = [
          {
            id: "active",
            name: milestoneName,
            status: "active",
            workItemSlugs: snapshot.workItems.slice(0, 3).map((item) => item.slug),
          },
          {
            id: "planned",
            name: `Planned 计划 ${"里程碑".repeat(20)}`,
            status: "planned",
            workItemSlugs: snapshot.workItems.slice(3).map((item) => item.slug),
          },
          ...[1, 2, 3].map((index) => ({
            id: `shipped-${index}`,
            name: `Shipped milestone ${index} ${"已交付".repeat(15)}`,
            status: "shipped" as const,
            workItemSlugs: [],
          })),
        ];
        snapshot.attentionItems = [
          {
            kind: "login-required",
            id: "login",
            title: "Sign in",
            agent: "codex",
            workItem: null,
            ticket: null,
            stintId: null,
            details: "",
            raisedAt: "2026-10-13T10:00:00Z",
            loginCommand: "codex login",
          },
        ];
        let publish = () => {};
        await page.routeWebSocket("**/api/live", (socket) => {
          publish = () => socket.send(JSON.stringify(snapshot));
          connected.release();
        });
        await page.route("**/api/project", async (route) => {
          await request.ready;
          await route.fulfill({ status: 503 });
        });
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        await expect(page.getByRole("status")).toHaveText(t.connection.reading);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("overview-loading.png"), fullPage: true });
        request.release();
        await expect(page.getByRole("alert")).toHaveText(t.connection.errors.requestFailed(503));
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("overview-error.png"), fullPage: true });
        await connected.ready;
        publish();
        const overview = page.getByRole("main");
        const featured = overviewData(snapshot).featured;
        if (!featured) throw new Error("Missing featured milestone");
        for (const title of [
          snapshot.workItems[0].title,
          `${t.overview.attention} 1`,
          t.overview.running,
          featured.milestone.name,
          t.overview.stages,
          t.overview.lastSevenDays,
        ]) {
          await expect(
            overview.locator('[data-slot="card-title"]').filter({ hasText: title }),
          ).toBeVisible();
        }
        const milestoneCard = overview.locator('[data-slot="card"]').filter({
          has: page.getByRole("heading", { name: featured.milestone.name, exact: true }),
        });
        const featuredHeader = milestoneCard.locator('[data-slot="card-header"]').filter({
          has: page.getByRole("heading", { name: featured.milestone.name, exact: true }),
        });
        await expect(featuredHeader.getByText(t.overview.eyebrows.milestones)).toBeVisible();
        await overview.getByText(`1 ${t.overview.moreMilestone}`).click();
        await expect(overview.getByText(t.overview.progressIncomplete)).toBeVisible();
        await expect(
          overview.getByRole("button", { name: snapshot.milestones[1].name }),
        ).toBeVisible();
        await overview.getByText(`3 ${t.overview.shippedMilestones}`).click();
        await expect(
          overview.getByRole("button", { name: snapshot.milestones[4].name }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("overview-full.png"), fullPage: true });
        const attention = overview
          .locator('[data-slot="card"]')
          .filter({ hasText: t.overview.attention });
        await attention.locator('[data-slot="card-content"] button').first().click();
        const queue = page.locator(".needs-you-queue");
        await expect(queue).toBeVisible();
        await assertLayout(page);
        await queue.getByRole("button", { name: t.needsYou.close }).click();
        snapshot.workItems[0].github = {
          ...github,
          ticketsStale: false,
          ticketsKnown: false,
        };
        publish();
        await expect(
          overview.getByText(`${t.overview.tickets}: ${t.overview.unavailable}`),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({
          path: info.outputPath("overview-unavailable.png"),
          fullPage: true,
        });
        await overview.getByRole("button", { name: milestoneName }).click();
        await expect(page).toHaveURL(/view=pipeline/);
        await expect(
          page
            .locator(".board-toolbar")
            .getByRole("combobox", { name: t.topBar.milestone, exact: true }),
        ).toContainText(milestoneName);
        await expect(page.locator(`[data-work-item="${stale.slug}"]`)).toHaveCount(0);
      });
    }
  }
}

test("Needs you badge fits 7, 42 and 99+", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("stintwork.language", "en"));
  const permission = richSnapshot.attentionItems.find((item) => item.kind === "permission");
  if (!permission) throw new Error("Rich fixture is missing a permission item");
  let snapshot = structuredClone(richSnapshot);
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  for (const [count, text] of [
    [7, "7"],
    [42, "42"],
    [150, "99+"],
  ] as const) {
    snapshot = {
      ...richSnapshot,
      attentionItems: Array.from({ length: count }, (_, index) => ({
        ...structuredClone(permission),
        id: `permission-${index}`,
      })),
    };
    await page.goto("/?view=overview");
    const trigger = page.locator("#needs-you-trigger");
    const badge = trigger.locator("[data-needs-you-badge]");
    await expect(badge).toHaveText(text);
    const bounds = await badge.evaluate((element) => {
      const badge = element.getBoundingClientRect();
      const parent = element.closest("#needs-you-trigger");
      if (!parent) throw new Error("Badge is missing its trigger");
      const trigger = parent.getBoundingClientRect();
      return {
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        left: badge.left,
        right: badge.right,
        triggerLeft: trigger.left,
        triggerRight: trigger.right,
      };
    });
    expect(bounds.scrollWidth, `Badge ${text} must not overflow`).toBeLessThanOrEqual(
      bounds.clientWidth,
    );
    expect(bounds.left, `Badge ${text} extends too far left`).toBeGreaterThanOrEqual(
      bounds.triggerLeft - 8,
    );
    expect(bounds.right, `Badge ${text} extends too far right`).toBeLessThanOrEqual(
      bounds.triggerRight + 8,
    );
  }
});
