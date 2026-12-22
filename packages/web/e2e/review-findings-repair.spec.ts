// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      test(`failed findings repair ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "review";
        item.column = "review";
        item.stages = {};
        item.activeStint = null;
        item.headCommit = "reviewed";
        item.reviewRound = { phase: "waiting", automatic: true, reason: "report-invalid" };
        snapshot.attentionItems = [];
        const review = {
          ...active,
          id: "review",
          stage: "review",
          ticket: null,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "reviewed",
          findings: {
            commit: "reviewed",
            findings: null,
            error: "stint.findingsRepairFailed",
            firstRawReply: "First malformed reply",
            rawReply: "Second malformed reply",
          },
          events: [],
          recovery: undefined,
        };
        item.stints = [summarizeStint(review)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/*", (route) => route.fulfill({ json: { stint: review } }));
        await page.route("**/api/work-items/*/diff", (route) =>
          route.fulfill({
            json: {
              branch: "feature",
              mainBranch: "main",
              mainCommit: "main",
              mergeBase: "base",
              headCommit: "reviewed",
              files: [],
            },
          }),
        );
        await page.route("**/api/work-items/*/checks", (route) =>
          route.fulfill({ json: { commands: [], checks: [] } }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect(page.getByText(t.conversation.reviewRound.invalid)).toBeVisible();
        const round = page.getByRole("region", { name: t.conversation.reviewRound.title(1) });
        const original = round.getByRole("button", { name: t.review.findings.rawReply });
        await original.focus();
        await page.keyboard.press("Space");
        await expect(round.getByText("First malformed reply")).toBeVisible();
        await expect(round.getByText("Second malformed reply")).toBeVisible();
        await page.keyboard.press("Space");
        if (width < 640) {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.moreActions })
            .click();
          await page.getByRole("menuitem", { name: t.stints.openReview, exact: true }).click();
        } else {
          await page
            .locator(".drawer-header")
            .getByRole("button", { name: t.stints.openReview, exact: true })
            .click();
        }
        const dialog = page.getByRole("dialog");
        if (width < 768) await dialog.getByRole("button", { name: t.review.diff.findings }).click();
        await expect(dialog.getByRole("alert")).toContainText(
          t.coreText["stint.findingsRepairFailed"],
        );
        const disclosure = dialog.getByRole("button", { name: t.review.findings.rawReply });
        await disclosure.focus();
        await expect(disclosure).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(dialog.getByText("First malformed reply")).toBeVisible();
        await expect(dialog.getByText("Second malformed reply")).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("findings-repair.png") });
      });
