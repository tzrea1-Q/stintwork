// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { replyDockFixture } from "./reply-dock.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

async function setup(page: Page, language: "en" | "zh-CN", met: boolean) {
  const { snapshot, stint } = replyDockFixture(met);
  const item = snapshot.workItems[0];
  const replies: unknown[] = [];
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await stubLanguagePreference(page, language);
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/agents/models", (route) => route.fulfill({ json: { agents: {} } }));
  await page.route("**/api/agents/*/models", (route) => route.fulfill({ json: { catalog: null } }));
  await page.route(`**/api/stints/${stint.id}`, (route) => route.fulfill({ json: { stint } }));
  await page.route("**/api/stints/*/replies", async (route) => {
    replies.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: {} });
  });
  let connected = false;
  await page.routeWebSocket("**/api/live", (socket) => {
    connected = true;
    socket.send(JSON.stringify(snapshot));
  });
  await page.addInitScript((value) => localStorage.setItem("stintwork.language", value), language);
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  await expect.poll(() => connected).toBe(true);
  return replies;
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390] as const) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      for (const met of [false, true]) {
        test(`${met ? "met" : "waiting"} ${width} ${language} ${scheme}`, async ({
          page,
        }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ colorScheme: scheme });
          const replies = await setup(page, language, met);
          const panel = page.locator("[data-reply-panel]");
          if (met) {
            await expect(panel).toHaveCount(0);
            await expect(
              page.getByText(t.conversation.closeStage.ready(language === "en" ? "Spec" : "规格")),
            ).toBeVisible();
          } else {
            await expect(panel).toBeVisible();
            await expect(
              panel.getByText(t.conversation.noTicketsYet, { exact: false }),
            ).toBeVisible();
            const input = page.locator("[data-composer-reply]");
            await expect(
              page.locator("[data-request-section]").locator("..").getByRole("textbox"),
            ).toHaveCount(1);
            await expect(input).toBeFocused();
            await expect(
              panel.getByRole("button", { name: t.conversation.viewFullMessage }),
            ).toBeVisible();
            if (width === 1440)
              await expect
                .poll(() => panel.evaluate((node) => node.scrollHeight <= node.clientHeight + 1))
                .toBe(true);
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("reply-panel.png") });
            await panel.getByRole("button", { name: t.conversation.replyMore }).focus();
            await page.keyboard.press("Enter");
            await expect(page.getByRole("menuitem", { name: /Approve|批准/ })).toBeVisible();
            await page.keyboard.press("Escape");
            await input.fill("Looks good");
            await input.press("Control+Enter");
            await expect.poll(() => replies.length).toBe(1);
            await expect(panel).toHaveCount(0);
          }
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`${met ? "met" : "reply"}.png`) });
        });
      }
    }
  }
}
