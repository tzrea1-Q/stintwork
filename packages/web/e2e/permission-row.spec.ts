// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { setup } from "./permission-row.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390] as const) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`permission row ${width} ${language} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        const { answers } = await setup(page, "permission", language);
        const row = page
          .getByRole("region", { name: t.conversation.title })
          .locator("[data-permission-id]")
          .first();
        await expect(row.getByText("printf request-dock-check first")).toBeVisible();
        await expect(row.getByText(t.conversation.waitingApproval)).toBeVisible();
        const composer = page.getByRole("textbox", { name: t.conversation.reply });
        await expect(composer).toHaveAttribute(
          "placeholder",
          t.conversation.declineAndRedirect("Codex"),
        );
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("permission-row.png") });
        const decline = row.getByRole("button", { name: t.conversation.decline, exact: true });
        const approve = row.getByRole("button", {
          name: t.conversation.permissionApprove,
          exact: true,
        });
        const more = row.getByRole("button", { name: t.conversation.permissionMore, exact: true });
        await page.locator("body").click({ position: { x: 1, y: 1 } });
        for (
          let index = 0;
          index < 100 && !(await decline.evaluate((node) => node === document.activeElement));
          index++
        )
          await page.keyboard.press("Tab");
        await expect(decline).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(approve).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(more).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menuitem", { name: "Always allow" })).toBeVisible();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Alt+a");
        await expect.poll(() => answers.length).toBe(1);
        expect(answers[0]).toEqual({ id: "first", optionId: "yes" });
      });
      test(`redirect ${width} ${language} ${scheme}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await setup(page, "permission", language);
        const order: string[] = [];
        await page.route("**/api/stints/*/permissions/*", (route) => {
          order.push(`permission:${route.request().postDataJSON().optionId}`);
          return route.fulfill({ json: {} });
        });
        await page.route("**/api/stints/*/replies", (route) => {
          order.push("reply");
          return route.fulfill({ json: {} });
        });
        await page.getByRole("textbox", { name: t.conversation.reply }).fill("Redirect the work");
        await page.keyboard.press("Enter");
        await expect.poll(() => order.length).toBe(2);
        expect(order).toEqual(["permission:no", "reply"]);
      });
    }
  }
}
