// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { ticketProgressFixture, ticketConflictFixture } from "../src/ticket-stint-fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390, 360]) {
    for (const scheme of width === 1440 || width === 390 ? ["light", "dark"] : ["light"]) {
      test(`ticket stint selection ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const { snapshot, earlier, question, busy } = ticketProgressFixture();
        await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/previous", (route) =>
          route.fulfill({ json: { stint: earlier } }),
        );
        await page.route("**/api/stints", (route) =>
          route.fulfill({ status: 409, json: { reason: "Attempt changed" } }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        const target = page.locator("[data-ticket-target] button").first();
        await expect(target).toContainText(t.stints.briefTicket(1));
        await expect(page.locator("[data-permission-panel]")).toBeInViewport();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("permission.png") });
        const progress = page.getByRole("button", { name: t.conversation.sequence.progress });
        await progress.focus();
        await page.keyboard.press("Enter");
        const list = page.getByRole("dialog", { name: t.conversation.sequence.progress });
        await expect(list).toHaveCSS("opacity", "1");
        await expect(list.locator('[data-ticket-number="5"]')).toContainText(
          t.conversation.sequence.pendingMerge,
        );
        await expect(list.locator('[data-ticket-number="6"]')).toContainText(
          t.conversation.sequence.verified,
        );
        await expect(list.locator('[data-ticket-number="7"]')).toContainText(t.stints.blockedBy);
        const retained = list.locator('[data-ticket-number="6"]');
        const warning = retained.getByRole("button", {
          name: new RegExp(t.conversation.sequence.keptWorktree),
        });
        await warning.focus();
        await expect(warning).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(retained).toContainText(t.conversation.sequence.retention.ignored);
        await expect(retained).toContainText("/projects/long-directory/");
        await expect(retained).toContainText("stintwork-tickets/recovery/06-");
        await retained.scrollIntoViewIfNeeded();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("retained.png") });
        const retry = list.getByRole("button", { name: t.conversation.sequence.retryTicket("08") });
        await retry.focus();
        await expect(retry).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(list.getByRole("alert")).toHaveText("Attempt changed");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("progress.png") });
        await page.keyboard.press("Escape");
        await expect(progress).toBeFocused();
        await target.focus();
        await page.keyboard.press("Enter");
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        await assertLayout(page);
        await page.keyboard.press("ArrowDown");
        await expect(menu.getByRole("menuitem").nth(1)).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(target).toBeFocused();
        await expect(target).toContainText(question.id);
        await expect(page.getByText("Earlier attempt")).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("question.png") });
        await page.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(page.locator("[data-plan-approval]")).toBeVisible();
        await assertLayout(page);
        await target.click();
        await page.getByRole("menuitem").filter({ hasText: busy.id }).click();
        await expect(page.locator("[data-ticket-target]")).toContainText(
          `${t.conversation.requests} (3)`,
        );
        await expect(page.getByRole("textbox", { name: t.conversation.reply })).toBeInViewport();
        await assertLayout(page);
      });

      test(`ticket failure beside active peers ${language} ${width} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        const { snapshot, item, earlier } = ticketProgressFixture();
        item.stints = item.stints.filter((s) => s.ticket !== 5);
        item.sequence = { state: "paused", reason: "stint-failed", ticket: 8 };
        await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/previous", (route) =>
          route.fulfill({ json: { stint: earlier } }),
        );
        await page.route("**/api/stints", (route) =>
          route.fulfill({ status: 409, json: { reason: "Attempt changed" } }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        await expect(page.locator("[data-permission-panel]")).toBeInViewport();
        const next = page.getByRole("button", { name: t.conversation.nextRequest });
        for (let i = 0; i < 3; i++) await next.click();
        const retry = page.getByRole("button", { name: t.conversation.sequence.retryTicket("08") });
        await page.getByRole("button", { name: t.conversation.previousRequest }).focus();
        await page.keyboard.press("Tab");
        await expect(retry).toBeFocused();
        await expect(retry).toBeInViewport();
        await expect(retry).toHaveCSS("outline-style", "solid");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("failure.png") });
        const request = page.waitForRequest((req) => req.url().endsWith("/api/stints"));
        await page.keyboard.press("Enter");
        expect((await request).postDataJSON()).toMatchObject({
          ticket: 8,
          retryStintId: "failed-8",
        });
        await expect(page.getByRole("alert")).toHaveText("Attempt changed");
        await page.getByRole("button", { name: t.conversation.previousRequest }).click();
        await expect(page.locator("[data-plan-approval]")).toBeVisible();
      });

      test(`ticket conflict recovery ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const labels = t.conversation.sequence;
        const { snapshot, paths, earlier, before, item } = ticketConflictFixture();
        const sequence = item.sequence;
        if (
          sequence?.state !== "paused" ||
          sequence.reason !== "merge-blocked" ||
          !sequence.conflict
        )
          throw new Error("Missing conflict");
        sequence.conflict.problem = "unfinished";
        sequence.conflict.resolution = {
          state: "failed",
          id: "resolver-abcdef12-3456-7890-abcd-ef1234567890",
          error: "Agent disconnected",
        };
        await page.route("**/api/stints/result-5/ticket-merge/retry", (route) =>
          route.fulfill({ status: 409, json: {} }),
        );
        await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/previous", (route) =>
          route.fulfill({ json: { stint: earlier } }),
        );
        await page.route("**/api/stints/result-5/ticket-merge/verify", (route) =>
          route.fulfill({ json: { verified: false } }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        await expect(page.locator("[data-permission-panel]")).toBeInViewport();
        const next = page.getByRole("button", { name: t.conversation.nextRequest });
        for (let i = 0; i < 3; i++) await next.click();
        await expect(page.getByText(labels.mergeProblems.unfinished)).toBeVisible();
        const details = page.getByText(labels.mergeDetails);
        await expect(page.getByText(/Agent disconnected/)).toBeHidden();
        await details.click();
        await expect(page.getByText(/Agent disconnected/)).toBeVisible();
        await assertLayout(page);
        await details.click();
        await expect(page.getByText(new RegExp(before))).toBeVisible();
        await expect(page.getByText(new RegExp(paths[0]))).toBeVisible();
        const verify = page.getByRole("button", { name: labels.verifyMerge });
        await page.screenshot({ path: info.outputPath("conflict-reason.png") });
        await page.getByRole("button", { name: t.conversation.previousRequest }).focus();
        await page.keyboard.press("Tab");
        await expect(verify).toBeFocused();
        await expect(verify).toBeInViewport();
        await expect(verify).toHaveCSS("outline-style", "solid");
        await expect(verify).toHaveCSS("outline-width", "2px");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("conflict.png") });
        await page.keyboard.press("Tab");
        const retry = page.getByRole("button", { name: labels.retryResolution });
        await expect(retry).toBeFocused();
        await expect(retry).toBeInViewport();
        await expect(retry).toHaveCSS("outline-style", "solid");
        await expect(retry).toHaveCSS("outline-width", "2px");
        await page.screenshot({ path: info.outputPath("retry.png") });
        await page.keyboard.press("Enter");
        await expect(page.getByText(labels.retryResolutionFailed)).toBeVisible();
        await verify.press("Enter");
        await expect(page.getByText(labels.stillPaused)).toBeVisible();
        await page.getByRole("button", { name: t.conversation.previousRequest }).click();
        await expect(page.locator("[data-plan-approval]")).toBeVisible();
      });
    }
  }
}
