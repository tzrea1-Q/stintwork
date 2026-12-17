// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogBrief, dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { stubModelCatalog } from "./support/model-catalog";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      for (const target of ["stage", "ticket"] as const) {
        test(`${target} start card ${language} ${width} ${scheme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.emulateMedia({ colorScheme: scheme });
          await stubLanguagePreference(page, language);
          await stubModelCatalog(page);
          await page.addInitScript(
            (theme) => localStorage.setItem("stintwork.theme", theme),
            scheme,
          );
          const snapshot = structuredClone(dialogSnapshot);
          const item = snapshot.workItems[0];
          snapshot.agents = [{ ...codexProfile, displayName: "Codex" }];
          const finished = {
            ...recoveryStint("resumed"),
            workItem: item.slug,
            status: "finished" as const,
            endedAt: "2026-12-17T10:00:00Z",
            stage: "clarify",
            ticket: null,
          };
          item.activeStint = null;
          item.stints = [summarizeStint(finished)];
          if (target === "ticket") {
            item.stage = "implement";
            item.column = "implement";
            item.tickets = [
              {
                number: 1,
                slug: "ready",
                title: "A long ready ticket title ".repeat(8),
                status: "ready-for-agent",
                resolved: false,
                blockedBy: [],
                blocked: false,
                comments: [],
                body: "Ready",
                path: ".scratch/dialog-item/issues/01-ready.md",
              },
            ];
          }
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.route("**/api/stints/*", (route) =>
            route.fulfill({ json: { stint: finished } }),
          );
          await page.route("**/api/work-items/*/brief-preview*", (route) =>
            route.fulfill({ json: dialogBrief }),
          );
          await page.route("**/api/agents", (route) =>
            route.fulfill({ json: { agents: snapshot.agents } }),
          );
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const card = page.locator("[data-start-card]");
          const button = card.getByRole("button");
          await expect(card).toBeVisible();
          await expect(card).toContainText(t.conversation.next);
          await expect(card).toContainText(
            `Codex · ${t.conversation.stageOutput[target === "stage" ? "spec" : "implement"]}`,
          );
          await expect(card.locator(".brief-action > p")).toHaveCount(0);
          await expect(button).toHaveText(
            target === "stage"
              ? t.conversation.startStage(language === "en" ? "Spec" : "规格")
              : t.stints.startStint,
          );
          await expect(
            page.locator(".drawer-footer").getByText(t.conversation.repliesAfterStart),
          ).toHaveCount(0);
          await expect(
            page.locator(".drawer-footer").getByRole("button", { name: t.stints.openReview }),
          ).toHaveCount(0);
          if (target === "ticket")
            await expect(card.locator("[title]").first()).toHaveAttribute(
              "title",
              new RegExp(item.tickets[0].title.trim()),
            );
          if (width === 390) {
            const cardBox = await card.boundingBox();
            const buttonBox = await button.boundingBox();
            if (!cardBox || !buttonBox) throw new Error("Missing start card geometry");
            expect(buttonBox.width).toBeGreaterThan(cardBox.width - 40);
          }
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("start-card.png") });
          await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
          for (
            let i = 0;
            i < 100 && !(await button.evaluate((element) => element === document.activeElement));
            i++
          )
            await page.keyboard.press("Tab");
          await expect(button).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page.getByRole("dialog", { name: t.stints.briefPreview })).toBeVisible();
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath("start-preview.png") });
          await page.keyboard.press("Escape");
          await expect(button).toBeFocused();
        });
      }
    }
  }
}
