// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { fixtureEvents } from "./timeline.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`stop turn ${width} ${language} ${colorScheme}`, async ({ page }, info) => {
        await stubLanguagePreference(page, language);
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 700 });
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const active = {
          ...recoveryStint("resumed"),
          id: "stop-live",
          workItem: item.slug,
          waiting: false,
          events: fixtureEvents().filter(
            (event) => event.type !== "permission_request" && event.type !== "conversation_state",
          ),
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        let live: import("@playwright/test").WebSocketRoute | undefined;
        await page.routeWebSocket("**/api/live", (socket) => {
          live = socket;
          socket.send(JSON.stringify(snapshot));
        });
        let count = 0;
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route("**/api/stints/stop-live/interrupt", async (route) => {
          count++;
          await pending;
          await route.fulfill({ status: 202, json: {} });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const input = main.getByRole("textbox", { name: t.conversation.reply });
        await input.focus();
        await page.keyboard.press("Escape");
        await expect(
          main.getByRole("button", { name: t.conversation.stoppingTurn }),
        ).toBeDisabled();
        await expect(main.getByText(t.conversation.sendsAfterStop)).toBeVisible();
        await expect.poll(() => count).toBe(1);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("stop-pending.png") });
        live?.send(
          JSON.stringify({
            type: "stint",
            stintId: active.id,
            workItem: item.slug,
            sequence: 1,
            entry: {
              type: "event",
              at: new Date().toISOString(),
              event: { type: "conversation_state", state: "waiting" },
            },
          }),
        );
        release();
        await expect(main.getByRole("button", { name: t.conversation.send })).toBeVisible();
        await page.screenshot({ path: info.outputPath("stop-landed.png") });
      });
    }
  }
}
