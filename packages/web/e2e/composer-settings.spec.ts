// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`composer settings ${language} ${theme}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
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
                    { value: "a", name: "Model A" },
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
      await page.route("**/api/stints/settings-live/settings", (route) => {
        setting = route.request().postDataJSON();
        return route.fulfill({ status: 202, json: {} });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.getByRole("main", { name: item.title });
      await expect(main.getByText(t.conversation.settingsNextTurn)).toBeVisible();
      await expect(
        main.getByRole("combobox", { name: t.conversation.settingsModel }),
      ).toBeVisible();
      await expect(
        main.getByRole("combobox", { name: t.conversation.settingsEffort }),
      ).toBeVisible();
      const agent = main.getByText("Codex", { exact: true }).last();
      await expect(agent).toHaveJSProperty("tagName", "SPAN");
      await agent.hover();
      await expect(page.getByRole("tooltip")).toContainText(t.conversation.settingsAgentHint);
      await main.getByRole("combobox", { name: t.conversation.settingsPermission }).click();
      await page.getByRole("option", { name: t.stints.permissionLevels.autonomous }).click();
      await expect.poll(() => setting).toEqual({ setting: "permissionLevel", value: "autonomous" });
      await main.getByRole("combobox", { name: t.conversation.settingsModel }).click();
      await page.getByRole("option", { name: "Model B" }).click();
      await expect.poll(() => setting).toEqual({ setting: "model", value: "b" });
      await main.getByRole("combobox", { name: t.conversation.settingsEffort }).click();
      await page.getByRole("option", { name: "High" }).click();
      await expect.poll(() => setting).toEqual({ setting: "reasoning_effort", value: "high" });
    });
  }
}
