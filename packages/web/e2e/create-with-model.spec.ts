// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { claudeProfile, codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`create with a model ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const { snapshot } = largeRequestFixture();
        snapshot.workItems = [];
        snapshot.attentionItems = [];
        snapshot.agents = [codexProfile, claudeProfile];
        const entry = (model: string, name: string) => ({
          options: [
            { id: "model", name: "Model", currentValue: model, options: [{ value: model, name }] },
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
          effortsByModel: {},
          probedAt: "2026-01-01",
        });
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        let connected = false;
        await page.routeWebSocket("**/api/live", (socket) => {
          connected = true;
          socket.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/agents/models", (route) =>
          route.fulfill({
            json: {
              agents: {
                codex: entry("codex-model", "GPT-5.5"),
                claude: entry("claude-model", "Claude Opus 5.5"),
              },
              lastChoice: { agent: "claude", model: "claude-model" },
            },
          }),
        );
        await page.route("**/api/work-items/preview", (route) =>
          route.fulfill({ json: { slug: "new-item" } }),
        );
        await page.route("**/api/work-items", (route) => {
          expect(route.request().postDataJSON().start).toMatchObject({
            agent: "codex",
            model: "codex-model",
            reasoning_effort: "high",
            permissionLevel: "autonomous",
          });
          return route.fulfill({ status: 201, json: { slug: "new-item" } });
        });
        await page.goto("/?view=pipeline");
        await expect.poll(() => connected).toBe(true);
        await expect(
          page.getByRole("button", { name: t.board.createWorkItem, exact: true }),
        ).toBeVisible();
        await page.keyboard.press("c");
        const dialog = page.getByRole("dialog", { name: t.planning.create.title });
        await dialog.getByRole("textbox", { name: t.planning.create.titleLabel }).fill("New item");
        const submit = dialog.getByRole("button", {
          name: t.planning.create.start(language === "en" ? "Clarify" : "澄清", "Claude Opus 5.5"),
          exact: true,
        });
        await expect(submit).toBeEnabled();
        await expect(dialog.getByText(t.planning.create.agent, { exact: true })).toHaveCount(0);
        await dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }).focus();
        await page.keyboard.press("Enter");
        await expect(
          page.getByRole("button", { name: t.conversation.settingsPermission }),
        ).toBeVisible();
        await expect(page.getByRole("radio", { name: "High" })).toBeVisible();
        const popup = page.locator("[data-radix-popper-content-wrapper]").filter({
          has: page.getByRole("searchbox", { name: t.stints.modelPicker.search }),
        });
        await expect
          .poll(async () => {
            const bounds = await popup.boundingBox();
            return bounds && bounds.x >= 16 && bounds.x + bounds.width <= width - 16;
          })
          .toBe(true);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("model-picker.png") });
        await page.getByRole("button", { name: "Codex", exact: true }).click();
        await page.getByRole("option", { name: /GPT-5\.5/ }).click();
        await page.getByRole("radio", { name: "High" }).click();
        await page.keyboard.press("Escape");
        const permission = page.getByRole("button", {
          name: t.conversation.settingsPermission,
          exact: true,
        });
        await permission.click();
        await page
          .getByRole("menuitemradio", {
            name: new RegExp(`^${t.stints.permissionLevels.autonomous}`),
          })
          .click();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(permission).toBeFocused();
        await expect(
          dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
        ).toHaveAttribute("aria-expanded", "false");
        await dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }).click();
        await expect(
          dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
        ).toHaveAttribute("aria-expanded", "true");
        await page.keyboard.press("Escape");
        await expect(
          dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
        ).toBeFocused();
        await expect(dialog).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
        ).toHaveAttribute("aria-expanded", "false");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("create.png") });
        const selectedSubmit = dialog.getByRole("button", {
          name: t.planning.create.start(language === "en" ? "Clarify" : "澄清", "GPT-5.5"),
          exact: true,
        });
        await selectedSubmit.focus();
        await page.keyboard.press("Enter");
        await expect(dialog).toHaveCount(0);
      });
    }
  }
}
