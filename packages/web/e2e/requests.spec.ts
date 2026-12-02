// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import type { Stint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { finishRequestPanel, largeRequestFixture, requestPanelFixture } from "./requests.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`requests navigate the large conversation at ${width}px ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot } = largeRequestFixture();
      const item = snapshot.workItems[0];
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
      await expect(area).toContainText("1 / 2");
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

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`request actions stay visible with long content at ${width}px ${language}`, async ({
      page,
    }) => {
      const t = language === "en" ? en : zhCN;
      const height = width === 390 ? 844 : 900;
      await page.setViewportSize({ width, height });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot, pending } = requestPanelFixture();
      let recorded: Stint = pending;
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.route("**/api/stints/panel", (route) =>
        route.fulfill({ json: { stint: recorded } }),
      );
      await page.route("**/api/work-items/recovery/close-stage", (route) =>
        route.fulfill({
          json: {
            stage: "clarify",
            nextStage: "spec",
            blockers: [],
            proposals:
              recorded.status === "running"
                ? []
                : [
                    { path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64) },
                    { path: "AGENTS.md", kind: "added", hash: "b".repeat(64) },
                  ],
            unresolved:
              recorded.status === "running" ? null : "Long unresolved question.\n\n".repeat(100),
          },
        }),
      );
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto("/?view=pipeline&item=recovery");
      const area = page.getByRole("region", { name: t.conversation.requests });
      const checkActions = async (label: string) => {
        const actions = area.locator("[data-request-actions]");
        await expect(actions).toHaveCount(1);
        await expect(actions.getByRole("button", { name: label })).toBeVisible();
        const body = area.locator("[data-request-body]");
        for (const position of [0, 1]) {
          await body.evaluate((node, fraction) => {
            node.scrollTop = fraction * node.scrollHeight;
          }, position);
          const bounds = await actions.boundingBox();
          expect(bounds).not.toBeNull();
          expect(bounds?.y).toBeGreaterThanOrEqual(0);
          expect((bounds?.y ?? height) + (bounds?.height ?? height)).toBeLessThanOrEqual(height);
          await expect(
            area.getByRole("button", { name: t.conversation.nextRequest }),
          ).toBeVisible();
        }
      };
      await expect(
        area.getByRole("status", { name: t.conversation.requestCount(1, 3) }),
      ).toHaveText("1 / 3");
      await checkActions(/Proceed/.source);
      await area.getByRole("button", { name: t.conversation.nextRequest }).click();
      await checkActions(t.conversation.send);
      await area.getByRole("button", { name: t.conversation.nextRequest }).click();
      await checkActions(t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"));
      recorded = finishRequestPanel(snapshot, pending);
      await page.reload();
      await expect(
        area.getByRole("status", { name: t.conversation.requestCount(1, 1) }),
      ).toHaveText("1 / 1");
      await expect(area.getByRole("checkbox", { name: /GLOSSARY/ })).toBeVisible();
      await expect(area.getByRole("checkbox", { name: /AGENTS/ })).toBeVisible();
      await checkActions(t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"));
      await expect(area.locator("[data-request-secondary]")).toHaveCount(0);
      const start = page
        .locator(".drawer-footer [data-request-secondary]")
        .getByRole("button", { name: t.stints.startStint });
      await expect(start).toBeVisible();
    });
  }
}
