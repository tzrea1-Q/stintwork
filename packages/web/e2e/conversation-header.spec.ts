// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  const t = language === "en" ? en : zhCN;
  for (const width of [1440, 1024, 768, 390]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`compact conversation header ${width} ${language} ${colorScheme}`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await stubLanguagePreference(page, language);
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const active = {
          ...recoveryStint("resumed"),
          id: "header-live",
          workItem: item.slug,
          waiting: true,
          events: fixtureEvents(),
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const main = page.getByRole("main", { name: item.title });
        const header = main.locator(".drawer-header");
        const heading = header.getByRole("heading", { name: item.title });
        const details = header.getByRole("button", { name: t.conversation.details });
        const more = header.getByRole("button", { name: t.stints.moreActions });
        const close = header.getByRole("button", { name: t.stints.closeWorkItem });
        const conversation = main.getByRole("region", { name: t.conversation.title });
        await expect(
          page
            .getByRole("region", { name: t.conversation.queuedMessages })
            .getByText("Fixture reply"),
        ).toBeVisible();
        await expect(heading).toHaveAttribute("title", item.title);
        await expect(details).toBeVisible();
        await expect(close).toBeVisible();
        await expect(page.getByRole("button", { name: t.needsYou.pendingPermissions })).toHaveCount(
          0,
        );
        if (width === 390) {
          const bounds = await conversation.boundingBox();
          expect(bounds?.y).toBeLessThanOrEqual(120);
        }
        if (width === 1440) {
          const bounds = await header.boundingBox();
          expect(bounds?.height).toBeLessThanOrEqual(52);
          const positions = await Promise.all(
            [heading, details, more, close].map((node) => node.boundingBox()),
          );
          const centers = positions.map((box) => (box?.y ?? 0) + (box?.height ?? 0) / 2);
          expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
        }
        await more.focus();
        await page.keyboard.press("Enter");
        const menu = page.getByRole("menu");
        await expect(menu.getByText(active.worktree.branch)).toBeVisible();
        await expect(menu.getByRole("menuitem", { name: t.conversation.inspect })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(more).toBeFocused();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("compact-conversation-header.png") });
      });
    }
  }
}
