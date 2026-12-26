// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`restore worktree ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        const { snapshot } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.activeStint = null;
        item.missingWorktree = { ownCommits: 1, behind: 1 };
        let attempts = 0;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/*/restore-worktree", (route) => {
          attempts++;
          if (attempts === 1)
            return route.fulfill({
              status: 409,
              json: {
                reason: "The worktree path is occupied: /fixture/worktree",
                reasonMessage: {
                  code: "git.worktreePathOccupied",
                  params: { path: "/fixture/worktree" },
                },
              },
            });
          delete item.missingWorktree;
          return route.fulfill({ json: { ok: true } });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const action = page.getByRole("button", { name: t.conversation.missingWorktree.action });
        await expect(action).toBeVisible();
        await action.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("alert")).toContainText(
          t.coreText["git.worktreePathOccupied"]({ path: "/fixture/worktree" }),
        );
        await expect(action).toBeFocused();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("restore-refusal.png") });
        await page.keyboard.press("Enter");
        await expect(action).toHaveCount(0);
        await expect(page.getByRole("region", { name: t.conversation.requests })).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("restored.png") });
      });
    }
  }
}
