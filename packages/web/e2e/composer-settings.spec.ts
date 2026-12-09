// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { claudeProfile, codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [1440, 1024, 768, 390]) {
      test(`composer settings ${language} ${theme} ${width}`, async ({ page }) => {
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
        snapshot.agents = [codexProfile, claudeProfile];
        const item = snapshot.workItems[0];
        const stint = {
          ...recoveryStint("resumed"),
          id: "settings-live",
          workItem: item.slug,
          waiting: false,
          events: [
            {
              type: "other" as const,
              kind: "config_option_update",
              update: {
                configOptions: [
                  {
                    id: "model",
                    name: "Model",
                    currentValue: "a",
                    options: [
                      { value: "a", name: "Model A with a very long display name" },
                      { value: "b", name: "Model B" },
                    ],
                  },
                  {
                    id: "reasoning_effort",
                    name: "Effort",
                    currentValue: "low",
                    options: [
                      { value: "low", name: "Low" },
                      { value: "high", name: "High" },
                    ],
                  },
                  {
                    id: "fast-mode",
                    name: "Speed",
                    currentValue: "off",
                    options: [
                      { value: "off", name: "Standard" },
                      { value: "on", name: "Fast" },
                    ],
                  },
                ],
              },
            },
            {
              type: "other" as const,
              kind: "settings_requested",
              update: { setting: "permissionLevel", value: "ask" },
            },
          ],
        };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/settings-live", (route) =>
          route.fulfill({ json: { stint } }),
        );
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        let setting: unknown;
        let interrupts = 0;
        await page.route("**/api/stints/settings-live/interrupt", (route) => {
          interrupts++;
          return route.fulfill({ status: 202, json: {} });
        });
        await page.route("**/api/stints/settings-live/settings", (route) => {
          setting = route.request().postDataJSON();
          return route.fulfill({ status: 202, json: {} });
        });
        await page.route("**/api/agents/models", (route) =>
          route.fulfill({ json: { agents: {} } }),
        );
        await page.route("**/api/agents/*/models", (route) =>
          route.fulfill({ json: { catalog: null } }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        await expect(main.getByTitle(t.conversation.settingsNextTurn)).toBeVisible();
        const model = main.getByRole("button", { name: t.stints.modelPicker.model });
        await expect(model).toContainText("Model A with a very long display name");
        const permission = main.getByRole("button", { name: t.conversation.settingsPermission });
        const stop = main.getByRole("button", { name: t.conversation.stopTurn });
        const assertSameRow = async (action: typeof stop) => {
          const controlBox = await model.boundingBox();
          const actionBox = await action.boundingBox();
          expect(controlBox).not.toBeNull();
          expect(actionBox).not.toBeNull();
          expect(
            Math.abs(
              (controlBox?.y ?? 0) +
                (controlBox?.height ?? 0) / 2 -
                (actionBox?.y ?? 0) -
                (actionBox?.height ?? 0) / 2,
            ),
          ).toBeLessThan(2);
        };
        await assertSameRow(stop);
        await assertLayout(page);
        await permission.click();
        await page
          .getByRole("menuitemradio", { name: new RegExp(t.stints.permissionLevels.autonomous) })
          .click();
        await expect
          .poll(() => setting)
          .toEqual({ setting: "permissionLevel", value: "autonomous" });
        await model.click();
        await assertLayout(page);
        await expect(page.getByRole("button", { name: claudeProfile.displayName })).toHaveAttribute(
          "aria-disabled",
          "true",
        );
        const search = page.getByRole("searchbox", { name: t.stints.modelPicker.search });
        await search.fill("Model B");
        await page.getByRole("option", { name: "Model B" }).click();
        await expect.poll(() => setting).toEqual({ setting: "model", value: "b" });
        await page.getByRole("radio", { name: "High" }).click();
        await expect.poll(() => setting).toEqual({ setting: "reasoning_effort", value: "high" });
        await page.getByRole("radio", { name: t.stints.modelPicker.fast }).click();
        await expect.poll(() => setting).toEqual({ setting: "speed", value: "on" });
        await page.getByRole("button", { name: t.stints.modelPicker.favourite }).click();
        await expect(
          page.getByRole("button", { name: t.stints.modelPicker.unfavourite }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(search).toBeHidden();
        await expect(stop).toBeVisible();
        expect(interrupts).toBe(0);
        await main.getByRole("textbox", { name: t.conversation.reply }).fill("Reply");
        await assertSameRow(main.getByRole("button", { name: t.conversation.send }));
      });
    }
  }
}
