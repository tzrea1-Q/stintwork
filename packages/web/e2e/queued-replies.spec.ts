// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { mergeStintEvent, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of width === 1440 || width === 390 ? ["light", "dark"] : ["light"]) {
      test(`queued replies ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          ({ language, theme }) => {
            localStorage.setItem("stintwork.language", language);
            localStorage.setItem("stintwork.theme", theme);
          },
          { language, theme },
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const stint = {
          ...recoveryStint("resumed"),
          id: "queue-live",
          workItem: item.slug,
          waiting: false,
          events: [
            {
              type: "developer_message" as const,
              id: "a",
              text: "First queued reply",
              delivery: "queued" as const,
            },
            {
              type: "developer_message" as const,
              id: "b",
              text: "Second queued reply",
              delivery: "queued" as const,
            },
          ],
        };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/queue-live", (route) => route.fulfill({ json: { stint } }));
        let socket: import("@playwright/test").WebSocketRoute | undefined;
        await page.routeWebSocket("**/api/live", (live) => {
          socket = live;
          live.send(JSON.stringify(snapshot));
        });
        let race = false;
        await page.route("**/api/stints/queue-live/replies/*", async (route) => {
          const id = route.request().url().split("/").at(-1) as string;
          if (race) {
            stint.events = mergeStintEvent(stint.events, {
              type: "reply_delivery",
              id,
              delivery: "delivered",
            }) as typeof stint.events;
            item.activeStint = { ...stint };
            socket?.send(JSON.stringify(snapshot));
            return route.fulfill({ status: 409, json: { code: "reply-delivered" } });
          }
          const event =
            route.request().method() === "DELETE"
              ? { type: "reply_delivery" as const, id, delivery: "withdrawn" as const }
              : {
                  type: "reply_edit" as const,
                  id,
                  text: route.request().postDataJSON().text as string,
                };
          stint.events = mergeStintEvent(stint.events, event) as typeof stint.events;
          item.activeStint = { ...stint };
          socket?.send(JSON.stringify(snapshot));
          return route.fulfill({ status: 202, json: {} });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const list = main.getByRole("region", { name: t.conversation.queuedMessages });
        const input = main.getByRole("textbox", { name: t.conversation.reply });
        await expect(list.getByRole("listitem")).toHaveCount(2);
        expect(await list.evaluate((element) => element.closest("fieldset"))).toBeNull();
        const listBox = await list.boundingBox();
        const composerBox = await input.locator("xpath=ancestor::fieldset").boundingBox();
        expect(listBox).not.toBeNull();
        expect(composerBox).not.toBeNull();
        expect((listBox?.y ?? 0) + (listBox?.height ?? 0)).toBeLessThanOrEqual(composerBox?.y ?? 0);
        await expect(list.getByText(t.conversation.queuedCount(2))).toHaveAttribute(
          "aria-live",
          "polite",
        );
        await expect(main.getByText(t.conversation.repliesQueued, { exact: true })).toHaveCount(0);
        await assertLayout(page);
        await list.getByRole("listitem").first().hover();
        await expect(list.getByRole("listitem").first().locator("[data-queued-actions]")).toHaveCSS(
          "opacity",
          "1",
        );
        await input.fill("Draft to preserve");
        await list
          .getByRole("listitem")
          .first()
          .getByRole("button", { name: t.conversation.editQueued })
          .click();
        await expect(input).toHaveValue("First queued reply");
        await expect(
          list.getByRole("listitem").first().locator("[data-queued-bubble]"),
        ).toHaveClass(/border-primary\/60/);
        await assertLayout(page);
        await input.fill("Discard this edit");
        await input.press("Escape");
        await expect(input).toHaveValue("Draft to preserve");
        await list
          .getByRole("listitem")
          .first()
          .getByRole("button", { name: t.conversation.editQueued })
          .click();
        await input.fill("Edited first reply");
        await input.press("Enter");
        await expect(list.getByRole("listitem").first()).toContainText("Edited first reply");
        await expect(input).toHaveValue("Draft to preserve");
        await list
          .getByRole("listitem")
          .last()
          .getByRole("button", { name: t.conversation.removeQueued })
          .click();
        await expect(list.getByRole("listitem")).toHaveCount(1);
        race = true;
        await list.getByRole("button", { name: t.conversation.removeQueued }).click();
        await expect(main.getByRole("alert")).toHaveText(t.conversation.replyAlreadySent);
        await expect(
          main.locator(".stint-event-developer_message").filter({ hasText: "Edited first reply" }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("queued-replies.png") });
      });
    }
  }
}
