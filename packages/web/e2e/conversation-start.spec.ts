// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogBrief, dialogSnapshot, gate } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`start survives a live snapshot ${language} ${width}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      snapshot.setup.tracker = "local-markdown";
      const item = snapshot.workItems[0];
      item.stage = "clarify";
      item.column = "clarify";
      item.worktreePath = undefined;
      item.stints = [];
      item.activeStint = null;
      const running = {
        ...recoveryStint("resumed"),
        id: "new-stint",
        workItem: item.slug,
        stage: "clarify",
        waiting: true,
      };
      let socket: WebSocketRoute | undefined;
      const release = gate();
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (ws) => {
        socket = ws;
        ws.send(JSON.stringify(snapshot));
      });
      await page.route("**/api/agents", (route) =>
        route.fulfill({ json: { agents: [codexProfile] } }),
      );
      await page.route(`**/api/work-items/${item.slug}/brief-preview`, (route) =>
        route.fulfill({ json: { ...dialogBrief, agent: "codex" } }),
      );
      await page.route("**/api/stints", async (route) => {
        await release.ready;
        await route.fulfill({
          contentType: "application/x-ndjson",
          body: [
            JSON.stringify({
              type: "preparation",
              stintId: running.id,
              progress: { phase: "installing" },
            }),
            JSON.stringify({ type: "result", status: 201, body: { id: running.id } }),
            "",
          ].join("\n"),
        });
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const main = page.locator("main.work-item-drawer");
      await expect(main.locator(".drawer-footer").getByText(t.markShipped.mark)).toHaveCount(0);
      await main.getByRole("button", { name: t.stints.moreActions }).click();
      await expect(page.getByRole("menuitem", { name: t.markShipped.mark })).toBeVisible();
      await page.keyboard.press("Escape");
      await main.getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ }).click();
      const preview = page.getByRole("dialog", { name: t.stints.briefPreview });
      await expect(preview.getByRole("heading", { name: t.stints.fullPrompt })).toBeVisible();
      await preview.getByRole("button", { name: t.stints.start, exact: true }).click();
      await expect(
        preview.getByText(t.stints.preparation.preparing, { exact: true }),
      ).toBeVisible();
      item.activeStint = running;
      item.stints = [summarizeStint(running)];
      if (!socket) throw new Error("Live socket did not connect");
      socket.send(JSON.stringify(snapshot));
      const segment = main.locator("section[aria-label]").locator(":scope > div > ol > li").first();
      await expect(segment.locator("h3")).toContainText("Codex");
      await expect(
        preview.getByText(t.stints.preparation.preparing, { exact: true }),
      ).toBeVisible();
      await assertLayout(page, { region: ".brief-preview-sheet" });
      await page.screenshot({ path: info.outputPath("preparation.png") });
      release.release();
      await expect(preview).toBeHidden();
      await expect(main.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
      await segment.locator(":scope > details > summary").click();
      await expect(segment.getByText(t.conversation.waiting, { exact: true })).toBeVisible();
      await page.screenshot({ path: info.outputPath("running.png") });
    });
  }
}
