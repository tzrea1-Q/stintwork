// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { assertShipLayout } from "./ship-layout";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const scheme of ["light", "dark"] as const)
      test(`Ship from conversation ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        const { snapshot } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "ship";
        item.column = "ship";
        item.activeStint = null;
        item.stints = [];
        item.memoryProposals = [];
        snapshot.attentionItems = [];
        let merged = 0;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/*/ship/preview-pr", (route) =>
          route.fulfill({
            json: {
              preview: {
                remote: "origin",
                remoteUrl: "https://example.com/repo",
                branch: "feature",
                base: "main",
                headCommit: "abc",
                title: "Title",
                body: "Body",
                confirmation: "token",
              },
            },
          }),
        );
        await page.route("**/api/work-items/*/ship/merge-local", (route) => {
          merged++;
          item.merged = { at: "2026-10-26T11:00:00Z", commit: "abc123456789" };
          return route.fulfill({ json: { merged: { commit: "abc" } } });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const requests = page.getByRole("region", { name: t.conversation.requests });
        const open = requests.getByRole("button", { name: t.review.ship.openPr });
        const card = requests.getByRole("region", { name: t.review.ship.label });
        await assertShipLayout(page, card, t.review.ship.openPr, t.review.ship.moreWays, info);
        await page.keyboard.press("Escape");
        await open.focus();
        await page.keyboard.press("Enter");
        const dialog = page.getByRole("dialog", { name: t.review.ship.confirmPublishing });
        await expect(dialog).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ship-confirmation.png") });
        await page.keyboard.press("Escape");
        await expect(open).toBeFocused();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ship-actions.png") });
        await requests.getByRole("button", { name: t.review.ship.moreWays }).click();
        await page.getByRole("menuitem", { name: t.review.ship.localOnly }).click();
        await expect.poll(() => merged).toBe(1);
        await page.reload();
        const main = page.getByRole("main", { name: item.title });
        await expect(
          main
            .getByRole("region", { name: t.conversation.title })
            .getByText(t.card.shipped, { exact: true }),
        ).toBeVisible();
        await expect(main.getByText(t.conversation.merged(undefined, "abc1234"))).toBeVisible();
        await expect(
          main.getByRole("button", { name: t.review.ship.local, exact: true }),
        ).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ship-merged.png") });
        item.merged = { at: "2026-10-26T11:00:00Z", commit: "abc123456789", pr: "42" };
        await page.reload();
        await expect(main.getByText(t.conversation.merged("42", "abc1234"))).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("ship-pr-merged.png") });
      });
