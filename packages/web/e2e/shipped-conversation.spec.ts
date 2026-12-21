// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const [width, theme] of [
    [1440, "light"],
    [1440, "dark"],
    [390, "light"],
  ] as const)
    test(`shipped conversation ${language} ${width} ${theme}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
      await stubLanguagePreference(page, language);
      const snapshot = recoverySnapshot();
      const item = snapshot.workItems[0];
      const commit = "a".repeat(40);
      item.merged = { at: "2026-12-20T00:00:00Z", commit: "b".repeat(40) };
      item.headCommit = item.merged.commit;
      item.evidenceChangedPaths = { [commit]: ["src/unrelated.ts"] };
      item.activeStint = null;
      item.stints = [];
      item.checkCommands = Array.from({ length: 5 }, (_, i) => ({
        name: `Check ${i + 1}`,
        command: `check-${i + 1}`,
      }));
      item.checks = item.checkCommands.map((command) => ({
        ...command,
        commit,
        status: "passed",
        durationMs: 790,
        outputExcerpt: "",
      }));
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.route("**/api/work-items/**", (route) => route.fulfill({ status: 404, json: {} }));
      await page.goto("/?view=pipeline&item=recovery");
      const conversation = page.getByRole("region", { name: t.conversation.title });
      const line = conversation.getByRole("button", {
        name: new RegExp(t.review.checks.whenShipped),
      });
      await expect(line).toBeVisible();
      await expect(line).toHaveAttribute("aria-expanded", "false");
      await expect(conversation).not.toContainText(t.review.checks.stale);
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("folded.png") });
      await line.click();
      await expect(
        conversation.getByRole("list", { name: t.review.checks.latest }).locator(":scope > li"),
      ).toHaveCount(5);
      await expect(conversation).not.toContainText(t.review.checks.stale);
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("open.png") });
    });
