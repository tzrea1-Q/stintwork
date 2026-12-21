// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { setup } from "./permission-row.fixture";

const command =
  "cd packages/web && PLAYWRIGHT_PORT=49174 node_modules/.bin/playwright test --workers=2 --reporter=list --output=coverage/e2e/ct04-first review-gate-blockers.spec.ts dialogs.spec.ts -g 'Review blockers failed-checks|review: loading' > /private/tmp/ct04-e2e.log 2>&1; tail -15 /private/tmp/ct04-e2e.log";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 768, 390]) {
    test(`permission panel ${language} ${width}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const { answers } = await setup(page, "walkthrough", language);
      const panel = page.locator("[data-permission-panel]");
      const conversation = page.getByRole("region", { name: t.conversation.title });
      const composer = page.getByRole("textbox", { name: t.conversation.reply });
      await expect(panel).toBeVisible();
      await expect(panel.getByText(t.conversation.permissionPanelTitle("Codex"))).toBeVisible();
      await expect(
        panel.getByRole("status", { name: t.conversation.requestCount(1, 2) }),
      ).toBeVisible();
      await expect(
        panel.getByText(t.conversation.permissionOutside("/private/tmp/ct04-e2e.log")),
      ).toBeVisible();
      await expect(panel.locator("pre")).toHaveText(command);
      await expect(
        panel.getByRole("button", { name: t.conversation.permissionAlwaysPrefix }),
      ).toBeVisible();
      await expect(panel.getByText("cd packages/web", { exact: true })).toBeVisible();
      await conversation.evaluate((node) => {
        node.scrollTop = 0;
      });
      await expect(panel).toBeInViewport();
      await expect(composer).toBeInViewport();
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("permission-panel.png") });
      await page.keyboard.press("Alt+a");
      await expect.poll(() => answers.length).toBe(1);
      expect(answers[0]).toEqual({ id: "first", optionId: "allow_once" });
      await expect(panel.locator("pre")).toHaveText("printf request-dock-check second");
      await expect(composer).toBeFocused();
      await page.keyboard.press("Alt+d");
      await expect.poll(() => answers.length).toBe(2);
      expect(answers[1]).toEqual({ id: "second", optionId: "no" });
    });
  }
}
