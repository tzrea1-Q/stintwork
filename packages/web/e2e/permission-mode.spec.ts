// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint, type Stint } from "@stintwork/core";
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
      for (const state of ["no-stint", "running", "queued"] as const) {
        test(`permission ${state} ${language} ${width} ${theme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ colorScheme: theme as "light" | "dark" });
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
          const stint: Stint = {
            ...recoveryStint("resumed"),
            id: "permission-mode",
            workItem: item.slug,
            waiting: false,
            events:
              state === "queued"
                ? [
                    {
                      type: "other" as const,
                      kind: "settings_requested",
                      update: { setting: "permissionLevel", value: "ask" },
                    },
                    {
                      type: "developer_message" as const,
                      id: "queued",
                      text: "Queued reply",
                      delivery: "queued" as const,
                    },
                  ]
                : [],
          };
          item.activeStint = state === "no-stint" ? null : stint;
          item.stints = state === "no-stint" ? [] : [summarizeStint(stint)];
          item.permissionLevel = "edit-freely";
          let submitted: unknown;
          let sendUpdate = () => {};
          await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.route("**/api/stints/permission-mode", (route) =>
            route.fulfill({ json: { stint } }),
          );
          await page.route("**/api/agents/models", (route) =>
            route.fulfill({ json: { agents: {} } }),
          );
          await page.route("**/api/agents/*/models", (route) =>
            route.fulfill({ json: { catalog: null } }),
          );
          await page.route("**/api/work-items/*/permission-level", (route) => {
            submitted = route.request().postDataJSON();
            return route.fulfill({ json: { permissionLevel: "autonomous" } });
          });
          await page.route("**/api/stints/permission-mode/settings", (route) => {
            submitted = route.request().postDataJSON();
            stint.events.push({
              type: "other",
              kind: "settings_requested",
              update: { setting: "permissionLevel", value: "autonomous" },
            });
            item.activeStint = { ...stint };
            item.stints = [summarizeStint(stint)];
            sendUpdate();
            return route.fulfill({ status: 202, json: {} });
          });
          await page.routeWebSocket("**/api/live", (socket) => {
            sendUpdate = () => socket.send(JSON.stringify(snapshot));
            sendUpdate();
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const main = page.getByRole("main", { name: item.title, exact: true });
          const permission = main.getByRole("button", {
            name: t.conversation.settingsPermission,
            exact: true,
          });
          const model = main.getByRole("button", { name: t.stints.modelPicker.model, exact: true });
          await expect(permission).toBeVisible();
          await expect(model).toBeVisible();
          if (state === "no-stint") {
            const hint = main.getByText(t.conversation.repliesAfterStart, { exact: true });
            await expect(hint).toBeVisible();
            expect(
              await hint.evaluate((element) => element.scrollWidth <= element.clientWidth),
            ).toBe(true);
            const hintBox = await hint.boundingBox();
            const permissionBox = await permission.boundingBox();
            if (!hintBox || !permissionBox) throw new Error("Missing idle composer geometry");
            expect(hintBox.x).toBeLessThan(permissionBox.x);
          } else
            await expect(
              main.getByText(t.conversation.repliesAfterStart, { exact: true }),
            ).toHaveCount(0);
          if (state === "queued") {
            const note = main.getByText(t.conversation.settingsAfterTurn, { exact: true });
            const permissionBox = await permission.boundingBox();
            const noteBox = await note.boundingBox();
            if (!permissionBox || !noteBox) throw new Error("Missing pending settings geometry");
            expect(noteBox.x - (permissionBox.x + permissionBox.width)).toBeGreaterThanOrEqual(8);
          }
          await expect(permission).toContainText(
            t.stints.permissionLevels[state === "queued" ? "ask" : "edit-freely"],
          );
          await expect(
            permission.locator(state === "queued" ? ".lucide-lock" : ".lucide-file-pen-line"),
          ).toBeVisible();
          await permission.focus();
          await page.keyboard.press("Enter");
          for (const level of ["ask", "edit-freely", "autonomous"] as const) {
            const option = page.getByRole("menuitemradio", {
              name: `${t.stints.permissionLevels[level]} ${t.stints.modelPicker.permissionDescriptions[level]}`,
              exact: true,
            });
            await expect(option).toBeVisible();
            await expect(
              option.locator(
                level === "ask"
                  ? ".lucide-lock"
                  : level === "edit-freely"
                    ? ".lucide-file-pen-line"
                    : ".lucide-shield-off",
              ),
            ).toBeVisible();
          }
          await assertLayout(page);
          await page.screenshot({
            path: info.outputPath(`permission-options-${state}.png`),
            fullPage: true,
          });
          await page.keyboard.press("Escape");
          await expect(permission).toBeFocused();
          await permission.press("Enter");
          const autonomous = page.getByRole("menuitemradio", {
            name: `${t.stints.permissionLevels.autonomous} ${t.stints.modelPicker.permissionDescriptions.autonomous}`,
            exact: true,
          });
          await page.keyboard.press("End");
          await expect(autonomous).toBeFocused();
          await page.keyboard.press("Enter");
          await expect
            .poll(() => submitted)
            .toEqual(
              state === "no-stint"
                ? { permissionLevel: "autonomous" }
                : { setting: "permissionLevel", value: "autonomous" },
            );
          await expect(permission).toBeFocused();
          await expect(permission).toContainText(t.stints.permissionLevels.autonomous);
          await expect(permission.locator(".lucide-shield-off")).toBeVisible();
          if (state !== "no-stint") {
            const noteBox = await main
              .getByText(t.conversation.settingsAfterTurn, { exact: true })
              .boundingBox();
            const permissionBox = await permission.boundingBox();
            if (!permissionBox || !noteBox) throw new Error("Missing pending settings geometry");
            expect(noteBox.x - (permissionBox.x + permissionBox.width)).toBeGreaterThanOrEqual(8);
          }
          await assertLayout(page);
          await page.screenshot({
            path: info.outputPath(`permission-selected-${state}.png`),
            fullPage: true,
          });
        });
      }
      test(`creation permission ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: theme as "light" | "dark" });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          ({ language, theme }) => {
            localStorage.setItem("stintwork.language", language);
            localStorage.setItem("stintwork.theme", theme);
          },
          { language, theme },
        );
        const snapshot = structuredClone(dialogSnapshot);
        snapshot.workItems = [];
        snapshot.attentionItems = [];
        snapshot.agents = [codexProfile];
        await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.route("**/api/agents/models", (route) =>
          route.fulfill({ json: { agents: {} } }),
        );
        await page.route("**/api/work-items/preview", (route) =>
          route.fulfill({ json: { slug: "new-item" } }),
        );
        let connected = false;
        await page.routeWebSocket("**/api/live", (socket) => {
          connected = true;
          socket.send(JSON.stringify(snapshot));
        });
        await page.goto("/?view=pipeline");
        await expect.poll(() => connected).toBe(true);
        await expect(
          page.getByRole("button", { name: t.board.createWorkItem, exact: true }),
        ).toBeVisible();
        await page.keyboard.press("c");
        const dialog = page.getByRole("dialog", { name: t.planning.create.title, exact: true });
        const permission = dialog.getByRole("button", {
          name: t.conversation.settingsPermission,
          exact: true,
        });
        await expect(
          dialog.getByRole("button", { name: t.stints.modelPicker.model, exact: true }),
        ).toBeVisible();
        await permission.focus();
        await page.keyboard.press("Enter");
        await expect(
          page.getByRole("menuitemradio", {
            name: `${t.stints.permissionLevels.autonomous} ${t.stints.modelPicker.permissionDescriptions.autonomous}`,
            exact: true,
          }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({
          path: info.outputPath("creation-permission-options.png"),
          fullPage: true,
        });
        await page
          .getByRole("menuitemradio", {
            name: `${t.stints.permissionLevels.autonomous} ${t.stints.modelPicker.permissionDescriptions.autonomous}`,
            exact: true,
          })
          .click();
        await expect(permission).toBeFocused();
        await expect(permission).toContainText(t.stints.permissionLevels.autonomous);
        await assertLayout(page);
        await page.screenshot({
          path: info.outputPath("creation-permission-selected.png"),
          fullPage: true,
        });
      });
    }
  }
}
