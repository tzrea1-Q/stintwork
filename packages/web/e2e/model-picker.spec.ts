// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { codexProfile, claudeProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogBrief, dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const theme of ["light", "dark"] as const) {
      test(`brief model picker ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        snapshot.agents = [codexProfile, claudeProfile];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/agents", (route) =>
          route.fulfill({ json: { agents: snapshot.agents } }),
        );
        await page.route("**/api/work-items/dialog-item/brief-preview", (route) =>
          route.fulfill({ json: dialogBrief }),
        );
        await page.route("**/api/agents/models", (route) =>
          route.fulfill({ json: { agents: {} } }),
        );
        const options = [
          {
            id: "model",
            category: "model",
            name: "Model",
            currentValue: "a",
            options: [
              { value: "a", name: "Alpha" },
              { value: "b", name: "Beta" },
            ],
          },
          {
            id: "reasoning_effort",
            category: "thought_level",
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
              { value: "off", name: "Off" },
              { value: "on", name: "On" },
            ],
          },
        ];
        await page.route("**/api/agents/*/models", (route) =>
          route.request().postDataJSON().confirm
            ? route.fulfill({ json: { catalog: { options, effortsByModel: {} } } })
            : route.fulfill({
                status: 409,
                json: {
                  code: "download-required",
                  download: {
                    source: "bundled",
                    downloadBytes: 136 * 1024 * 1024,
                    adapterVersion: "2.1.1",
                  },
                },
              }),
        );
        let submitted: unknown;
        await page.route("**/api/stints", (route) => {
          submitted = route.request().postDataJSON();
          return route.fulfill({ status: 409, json: { reason: "Fixture" } });
        });
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto("/?view=pipeline&item=dialog-item");
        await page.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }).click();
        const brief = page.getByRole("dialog", { name: t.stints.briefPreview });
        await brief.getByRole("button", { name: t.stints.modelPicker.model }).click();
        await expect(page.getByText(/136 MB/)).toBeVisible();
        await page.getByRole("button", { name: t.stints.modelPicker.load }).click();
        const search = page.getByRole("searchbox", { name: t.stints.modelPicker.search });
        const popup = page.locator("[data-model-search-rule]").locator(".. >> ..");
        const popupBox = await popup.boundingBox();
        const briefBox = await brief.boundingBox();
        expect(popupBox).not.toBeNull();
        if (popupBox && briefBox) {
          expect(popupBox.x).toBeGreaterThanOrEqual(0);
          expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(width);
          if (width === 1440) {
            expect(popupBox.x).toBeGreaterThanOrEqual(briefBox.x);
            expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(briefBox.x + briefBox.width);
            const searchRule = await page.locator("[data-model-search-rule]").boundingBox();
            const effortRule = await page.locator("[data-model-effort-rule]").boundingBox();
            expect(Math.abs((searchRule?.y ?? 0) - (effortRule?.y ?? 0))).toBeLessThan(2);
            const model = await page.getByRole("option").first().boundingBox();
            const effort = await page.getByRole("radio", { name: "Low" }).boundingBox();
            expect(Math.abs((model?.y ?? 0) - (effort?.y ?? 0))).toBeLessThan(2);
          }
        }
        await page.getByRole("button", { name: "Claude Code" }).click();
        await page.getByRole("button", { name: "Codex", exact: true }).click();
        await search.fill("Beta");
        await search.press("Enter");
        await page.getByRole("radio", { name: "High" }).click();
        await page.getByRole("radio", { name: t.stints.modelPicker.fast }).click();
        await page.getByRole("button", { name: t.stints.modelPicker.favourite }).click();
        await page.getByRole("button", { name: t.conversation.settingsPermission }).click();
        await page
          .getByRole("menuitemradio", { name: new RegExp(t.stints.permissionLevels.ask) })
          .click();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("model-picker.png") });
        await page.keyboard.press("Escape");
        await brief.getByRole("button", { name: t.stints.start, exact: true }).click();
        await expect
          .poll(() => submitted)
          .toMatchObject({
            agent: "codex",
            model: "b",
            reasoning_effort: "high",
            speed: "on",
            permissionLevel: "ask",
          });
      });
    }
  }
}

test("a fresh catalog does not start an agent when the picker opens", async ({ page }) => {
  await stubLanguagePreference(page, "en");
  await page.addInitScript(() => localStorage.setItem("stintwork.language", "en"));
  const snapshot = structuredClone(dialogSnapshot);
  snapshot.agents = [codexProfile];
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/agents", (route) =>
    route.fulfill({ json: { agents: snapshot.agents } }),
  );
  await page.route("**/api/work-items/dialog-item/brief-preview", (route) =>
    route.fulfill({ json: dialogBrief }),
  );
  await page.route("**/api/agents/models", (route) =>
    route.fulfill({
      json: {
        agents: {
          codex: {
            options: [
              {
                id: "model",
                name: "Model",
                currentValue: "a",
                options: [{ value: "a", name: "Alpha" }],
              },
            ],
            effortsByModel: {},
            probedAt: new Date().toISOString(),
          },
        },
      },
    }),
  );
  let loads = 0;
  await page.route("**/api/agents/*/models", (route) => {
    loads++;
    return route.fulfill({ json: {} });
  });
  await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
  await page.goto("/?view=pipeline&item=dialog-item");
  await page.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }).click();
  await page
    .getByRole("dialog", { name: en.stints.briefPreview })
    .getByRole("button", { name: en.stints.modelPicker.model })
    .click();
  await expect(page.getByRole("option", { name: /Alpha/ })).toBeVisible();
  expect(loads).toBe(0);
});
