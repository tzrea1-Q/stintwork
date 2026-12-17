// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of width === 1440 || width === 390 ? ["light", "dark"] : ["light"]) {
      test(`queued and carried settings ${language} ${width} ${theme}`, async ({ page }, info) => {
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
        snapshot.agents = [codexProfile];
        const item = snapshot.workItems[0];
        const stint = {
          ...recoveryStint("resumed"),
          id: "settings-carry",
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
                    options: [{ value: "high", name: "High" }],
                  },
                ],
              },
            },
            {
              type: "other" as const,
              kind: "settings_requested",
              update: { setting: "speed", value: "on" },
            },
            {
              type: "other" as const,
              kind: "settings_applied",
              update: { setting: "speed", value: "on" },
            },
            {
              type: "other" as const,
              kind: "settings_carried",
              update: { setting: "permissionLevel", value: "ask" },
            },
            {
              type: "other" as const,
              kind: "settings_carried",
              update: { setting: "model", value: "a" },
            },
            {
              type: "other" as const,
              kind: "settings_requested",
              update: { setting: "reasoning_effort", value: "high" },
            },
            {
              type: "other" as const,
              kind: "settings_applied",
              update: { setting: "reasoning_effort", value: "high" },
            },
            {
              type: "other" as const,
              kind: "settings_requested",
              update: { setting: "model", value: "b" },
            },
          ],
        };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/stints/settings-carry", (route) =>
          route.fulfill({ json: { stint } }),
        );
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/agents/models", (route) =>
          route.fulfill({ json: { agents: {} } }),
        );
        await page.route("**/api/agents/*/models", (route) =>
          route.fulfill({ json: { catalog: null } }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const picker = main.getByRole("button", { name: t.stints.modelPicker.model });
        await expect(picker).toContainText("Model B");
        await expect(picker.locator("[data-pending-mark]")).toBeVisible();
        await expect(picker).toHaveAccessibleDescription(t.conversation.settingsAfterTurn);
        await expect(main.getByText(t.conversation.settingsAfterTurn)).toBeVisible();
        await expect(
          main.getByText(
            `${t.stints.modelPicker.speed}: ${t.stints.modelPicker.fast} · ${t.conversation.settingsApplied}`,
          ),
        ).toBeVisible();
        await expect(
          main.getByText(
            `${t.conversation.settingsPermission}: ${t.stints.permissionLevels.ask} · ${t.conversation.settingsCarried}`,
          ),
        ).toBeVisible();
        await expect(
          main.getByText(
            `${t.stints.modelPicker.model}: Model A · ${t.conversation.settingsCarried}`,
          ),
        ).toBeVisible();
        await expect(
          main.getByText(
            `${t.stints.modelPicker.effort}: High · ${t.conversation.settingsApplied}`,
          ),
        ).toBeVisible();
        await expect(
          main.getByText(t.conversation.settingsApplied, { exact: false }).first(),
        ).toBeVisible();
        await expect(
          main.getByText(t.conversation.settingsCarried, { exact: false }).first(),
        ).toBeVisible();
        const pickerBox = await picker.boundingBox();
        const noteBox = await main.getByText(t.conversation.settingsAfterTurn).boundingBox();
        const footerBox = await main.locator("[data-composer-footer]").boundingBox();
        expect(pickerBox && noteBox && footerBox).toBeTruthy();
        expect(
          Math.abs(
            (pickerBox?.y ?? 0) +
              (pickerBox?.height ?? 0) / 2 -
              (noteBox?.y ?? 0) -
              (noteBox?.height ?? 0) / 2,
          ),
        ).toBeLessThan(3);
        expect((noteBox?.x ?? 0) + (noteBox?.width ?? 0)).toBeLessThanOrEqual(
          (footerBox?.x ?? 0) + (footerBox?.width ?? 0),
        );
        await picker.focus();
        await page.keyboard.press("Enter");
        await expect(
          page.getByRole("searchbox", { name: t.stints.modelPicker.search }),
        ).toBeFocused();
        await assertLayout(page);
        await page.keyboard.press("Escape");
        await expect(picker).toBeFocused();
        await expect(picker).toHaveCSS("outline-style", "none");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("settings.png"), fullPage: true });
      });
    }
  }
}
