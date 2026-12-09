// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`project language and stint at ${width}px ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      const previous = language === "en" ? "zh-CN" : "en";
      await page.setViewportSize({ width, height: 900 });
      const writes = await stubLanguagePreference(page, previous);
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const stint = {
        ...recoveryStint("resumed"),
        id: "language-stint",
        workItem: item.slug,
        brief: { ...recoveryStint("resumed").brief, language },
        events: [],
      };
      item.activeStint = stint;
      item.stints = [summarizeStint(stint)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const before = previous === "en" ? en : zhCN;
      await page.getByRole("button", { name: before.topBar.settings }).click();
      await page
        .getByRole("group", { name: before.topBar.language })
        .getByRole("menuitemradio", { name: t.topBar.languages[language] })
        .click();
      await expect.poll(() => writes).toContainEqual({ language });
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      const segment = page
        .getByRole("region", { name: t.conversation.title })
        .locator(":scope > div > ol > li")
        .first();
      await segment.locator(":scope > details > summary").click();
      await expect(
        segment.getByText(`${t.conversation.agentLanguage}: ${t.topBar.languages[language]}`),
      ).toBeVisible();
    });
  }
}
