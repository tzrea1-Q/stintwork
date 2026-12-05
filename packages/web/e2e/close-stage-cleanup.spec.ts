// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`cleanup retry ${language} ${width}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await stubLanguagePreference(page, language);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot, active } = largeRequestFixture();
      const item = snapshot.workItems[0];
      item.workflow = "feature";
      item.stage = "clarify";
      item.column = "clarify";
      const stint = { ...active, stage: "clarify", ticket: null, finishing: true, events: [] };
      item.activeStint = stint;
      item.stints = [summarizeStint(stint)];
      item.hasCloseStageProgress = true;
      const progress = {
        decisions: {},
        unresolvedConfirmed: false,
        steps: [
          { id: "handoff", status: "failed", error: "cleanup-blocked" },
          { id: "checkpoint", status: "pending" },
          { id: "memory", status: "pending" },
          { id: "approval", status: "pending" },
        ],
      };
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.route("**/api/stints/large-live", (route) => route.fulfill({ json: { stint } }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      let posts = 0;
      await page.route("**/api/work-items/*/close-stage", (route) => {
        if (route.request().method() === "POST") {
          posts++;
          if (posts === 1)
            return route.fulfill({
              status: 409,
              json: {
                code: "cleanup-blocked",
                cleanupReason: "Live possible writer: PID 456 (shell)",
                progress,
              },
            });
          return route.fulfill({ json: { stage: "spec" } });
        }
        return route.fulfill({
          json: {
            stage: "clarify",
            nextStage: "spec",
            blockers: [],
            proposals: [],
            unresolved: null,
            progress,
            cleanupReason: "Live possible writer: PID 123 (tool)",
          },
        });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const card = page.getByRole("region", {
        name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
      });
      await expect(card.getByRole("alert")).toContainText(t.conversation.closeStage.cleanupBlocked);
      await expect(card.getByRole("alert")).toContainText("PID 123 (tool)");
      await card.getByRole("button", { name: t.conversation.closeStage.retry }).click();
      await expect(card.getByRole("alert")).toContainText("PID 456 (shell)");
      await card.getByRole("button", { name: t.conversation.closeStage.retry }).click();
      await expect.poll(() => posts).toBe(2);
      await expect(card).toHaveCount(0);
    });
  }
}
