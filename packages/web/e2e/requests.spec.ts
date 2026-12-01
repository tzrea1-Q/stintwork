// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { fixtureEvents } from "./timeline.fixture";
import { assertLayout } from "./layout-check";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`requests navigate the large conversation at ${width}px ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const failed = {
        ...recoveryStint("resumed"),
        id: "failed",
        workItem: item.slug,
        status: "preparation-failed" as const,
        endedAt: "2026-10-01T00:00:01Z",
        startedAt: "2026-10-01T00:00:00Z",
      };
      const active = {
        ...recoveryStint("resumed"),
        id: "large-live",
        workItem: item.slug,
        waiting: true,
        events: fixtureEvents(),
      };
      item.activeStint = active;
      item.stints = [summarizeStint(failed), summarizeStint(active)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      let answered = 0;
      await page.route("**/api/stints/large-live/permissions/fixture-permission", (route) => {
        answered++;
        return route.fulfill({ json: {} });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const area = page.getByRole("region", { name: t.conversation.requests });
      await expect(area.getByText("Fixture permission")).toBeVisible();
      await expect(area).toContainText(`1 ${t.conversation.of} 2`);
      await area.getByRole("button", { name: t.conversation.nextRequest }).click();
      await expect(area.getByText("Latest fixture message")).toBeVisible();
      await area.getByRole("button", { name: t.conversation.showInConversation }).click();
      await expect(page.locator("#message-large-live-closing")).toBeFocused();
      await area.getByRole("button", { name: t.conversation.previousRequest }).click();
      await area.getByRole("button", { name: /Proceed/ }).click();
      expect(answered).toBe(1);
      await assertLayout(page);
    });
  }
}
