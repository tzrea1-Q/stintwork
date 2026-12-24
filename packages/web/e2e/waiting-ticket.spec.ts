// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { ticketStintFixture } from "../src/ticket-stint-fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`waiting ticket ${language} ${width}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await stubLanguagePreference(page, language);
      const { snapshot, item, busy } = ticketStintFixture();
      busy.waiting = true;
      item.activeStint = busy;
      item.additionalActiveStints = [];
      item.sequence = { state: "waiting", ticket: busy.ticket! };
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto("/?view=pipeline&item=recovery");
      await expect(page.getByText("“Progress on ticket 4”")).toBeVisible();
      await expect(
        page.getByRole("button", { name: t.conversation.sequence.acceptTicket("04") }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath("waiting-ticket.png") });
    });
  }
}
