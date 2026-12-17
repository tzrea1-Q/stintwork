// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import type { Stint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { finishRequestPanel, largeRequestFixture, requestPanelFixture } from "./requests.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`requests navigate the large conversation at ${width}px ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const { snapshot } = largeRequestFixture();
        const item = snapshot.workItems[0];
        const request = item.activeStint?.events.find(
          (event) => event.type === "permission_request",
        );
        if (request?.type !== "permission_request") throw new Error("Missing permission");
        request.details = JSON.stringify({
          rawInput: { command: `echo ${"long output ".repeat(100)}` },
        });
        request.options.push({ optionId: "always", name: "Allow always", kind: "allow_always" });
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        let answered = 0;
        await page.route("**/api/stints/large-live/permissions/fixture-permission", (route) => {
          answered++;
          return route.fulfill({ json: {} });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const permission = page.locator("[data-permission-id]");
        await expect(page.locator("[data-working-row]")).toBeVisible();
        await expect(
          permission.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
        ).not.toBeFocused();
        await expect(page.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
        await permission.getByRole("button", { name: t.conversation.approvalMore }).focus();
        await page.keyboard.press("Enter");
        await expect(
          page.getByRole("menuitem", { name: t.conversation.approvalAlwaysApprove }),
        ).toBeVisible();
        await page.getByRole("menuitem", { name: t.conversation.approvalShowDetails }).click();
        await expect(page.getByText(t.needsYou.fullPermissionJson)).toBeVisible();
        await page.keyboard.press("Escape");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("inline-permission.png") });
        await permission
          .getByRole("button", { name: t.conversation.approvalApprove, exact: true })
          .click();
        expect(answered).toBe(1);
        await expect(permission.getByRole("status")).toContainText("Proceed");
        await assertLayout(page);
      });
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`request actions stay visible with long content at ${width}px ${language}`, async ({
      page,
    }) => {
      const t = language === "en" ? en : zhCN;
      const height = width === 390 ? 844 : 900;
      await page.setViewportSize({ width, height });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot, pending } = requestPanelFixture();
      let recorded: Stint = pending;
      let closePosts = 0;
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.route("**/api/stints/panel", (route) =>
        route.fulfill({ json: { stint: recorded } }),
      );
      await page.route("**/api/work-items/recovery/close-stage", (route) => {
        if (route.request().method() === "POST") closePosts++;
        return route.fulfill({
          json: {
            stage: "clarify",
            nextStage: "spec",
            blockers: [],
            proposals:
              recorded.status === "running"
                ? []
                : [
                    { path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64) },
                    { path: "AGENTS.md", kind: "added", hash: "b".repeat(64) },
                  ],
            unresolved:
              recorded.status === "running" ? null : "Long unresolved question.\n\n".repeat(100),
          },
        });
      });
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto("/?view=pipeline&item=recovery");
      const area = page.getByRole("region", { name: t.conversation.requests });
      const checkActions = async (label: string) => {
        const actions = area.locator("[data-request-actions]");
        await expect(actions).toHaveCount(1);
        await expect(actions.getByRole("button", { name: label })).toBeVisible();
        if (label === t.conversation.closeStage.confirmApprove) {
          expect(await area.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
        }
        for (const position of [0, 1]) {
          await area.evaluate((node, fraction) => {
            node.scrollTop = fraction * node.scrollHeight;
          }, position);
          const bounds = await actions.boundingBox();
          expect(bounds).not.toBeNull();
          expect(bounds?.y).toBeGreaterThanOrEqual(0);
          expect((bounds?.y ?? height) + (bounds?.height ?? height)).toBeLessThanOrEqual(height);
        }
      };
      const permission = area.locator("[data-permission-id]");
      await expect(
        permission.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
      ).toBeVisible();
      await expect(
        permission.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
      ).not.toBeFocused();
      const requestScroll = permission.locator("[data-approval-detail]").first();
      await expect(requestScroll).toHaveText(`echo ${"long-command ".repeat(100)}`);
      expect(await requestScroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(
        true,
      );
      const actions = permission.locator("[data-request-actions]");
      for (const position of [0, 1]) {
        await requestScroll.evaluate((node, fraction) => {
          node.scrollTop = fraction * node.scrollHeight;
        }, position);
        await expect(actions).toBeInViewport({ ratio: 1 });
        await expect(
          actions.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
        ).toBeVisible();
      }
      await permission.getByRole("button", { name: t.conversation.approvalShowDetails }).click();
      await expect(page.getByRole("dialog").getByText(t.needsYou.fullPermissionJson)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(area.getByRole("button", { name: t.conversation.nextRequest })).toHaveCount(0);
      await area
        .getByRole("button", {
          name: new RegExp(
            t.conversation.closeStage
              .ready(language === "en" ? "Clarify" : "澄清")
              .replace(/[?？]/g, "."),
          ),
        })
        .click();
      await expect(page.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
      await expect(
        area.getByRole("region", {
          name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
        }),
      ).toBeVisible();
      await checkActions(t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"));
      expect(closePosts).toBe(0);
      recorded = finishRequestPanel(snapshot, pending);
      await page.reload();
      await expect(area.getByRole("button", { name: t.conversation.nextRequest })).toHaveCount(0);
      await area
        .getByRole("button", {
          name: new RegExp(
            t.conversation.closeStage
              .ready(language === "en" ? "Clarify" : "澄清")
              .replace(/[?？]/g, "."),
          ),
        })
        .click();
      await expect(area.getByRole("checkbox", { name: /GLOSSARY/ })).toBeVisible();
      await expect(area.getByRole("checkbox", { name: /AGENTS/ })).toBeVisible();
      await checkActions(t.conversation.closeStage.confirmApprove);
      await expect(area.locator("[data-request-secondary]")).toHaveCount(0);
      const start = page
        .locator(".drawer-footer [data-request-secondary]")
        .getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ });
      await expect(start).toBeVisible();
    });
  }
}
