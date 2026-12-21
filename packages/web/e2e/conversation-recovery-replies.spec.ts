// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const interrupted of [false, true]) {
      test(`recovered replies ${language} ${width} interrupted=${interrupted}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const stint = {
          ...recoveryStint("resumed"),
          id: "recovered",
          workItem: item.slug,
          status: interrupted ? ("interrupted" as const) : ("running" as const),
          waiting: !interrupted,
          endedAt: interrupted ? "2026-11-30T00:00:00Z" : null,
          checkpointCommit: interrupted ? "abcdef1234567890" : null,
          events: [
            {
              type: "developer_message" as const,
              id: "old",
              text: "Uncertain answer",
              delivery: "uncertain" as const,
            },
            {
              type: "developer_message" as const,
              id: "queued",
              text: "Pending answer",
              delivery: interrupted ? ("undelivered" as const) : ("queued" as const),
            },
          ],
        };
        item.activeStint = interrupted ? null : stint;
        item.stints = [summarizeStint(stint)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/recovered", (route) => route.fulfill({ json: { stint } }));
        const replies: { id: string; text: string }[] = [];
        await page.route("**/api/stints/recovered/replies", (route) => {
          replies.push(route.request().postDataJSON());
          return route.fulfill({ status: replies.length === 1 ? 503 : 202, json: {} });
        });
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const history = main.getByRole("region", { name: t.conversation.title, exact: true });
        const dock = main.getByRole("region", { name: t.conversation.requests });
        await expect(history.getByText(t.conversation.deliveryUncertain)).toBeVisible();
        await expect(history.getByRole("button", { name: t.conversation.sendAgain })).toHaveCount(
          0,
        );
        if (interrupted) await expect(main.getByText(t.conversation.undelivered)).toBeVisible();
        else
          await expect(
            main
              .getByRole("region", { name: t.conversation.queuedMessages })
              .getByText("Pending answer"),
          ).toBeVisible();
        if (interrupted) await expect(main.getByText(/abcdef1/).first()).toBeVisible();
        const resend = dock.getByRole("button", { name: t.conversation.sendAgain });
        if (interrupted) await expect(resend).toHaveCount(0);
        else {
          await expect(dock.getByText("Uncertain answer")).toBeVisible();
          await expect(resend).toBeInViewport();
        }
        await assertLayout(page);
        await page.screenshot({
          path: info.outputPath(`recovery-${language}-${width}-${interrupted}.png`),
        });
        expect(replies).toEqual([]);
        if (!interrupted) {
          await resend.press("Enter");
          await expect(dock.getByRole("alert")).toHaveText(t.conversation.actionFailed);
          await resend.press("Enter");
          await expect(resend).toHaveCount(0);
          expect(replies).toHaveLength(2);
          expect(replies[0].id).not.toBe("old");
          expect(replies[0].text).toBe("Uncertain answer");
          expect(replies[1]).toEqual(replies[0]);
          await expect(history.getByText(t.conversation.deliveryUncertain)).toBeVisible();
        }
      });
    }
  }
}
