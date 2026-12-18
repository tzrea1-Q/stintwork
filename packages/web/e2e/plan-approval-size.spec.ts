// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      for (const length of ["short", "long"] as const) {
        test(`${length} plan ${width} ${language} ${scheme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 1024 ? 640 : 900 });
          await page.emulateMedia({ colorScheme: scheme });
          const request = {
            ...recoveryPermission("live"),
            requestId: "plan-size",
            kind: "switch_mode" as const,
            details: JSON.stringify({
              rawInput: {
                plan:
                  length === "short"
                    ? "# Plan\n\nA short plan."
                    : `# Plan\n\n${"A detailed plan paragraph.\n\n".repeat(100)}`,
              },
            }),
          };
          const stint = { ...recoveryStint("resumed"), waiting: false, events: [request] };
          const snapshot = recoverySnapshot(stint);
          const item = snapshot.workItems[0];
          let connected = false;
          await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
          await stubLanguagePreference(page, language);
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.route(`**/api/stints/${stint.id}`, (route) =>
            route.fulfill({ json: { stint } }),
          );
          await page.routeWebSocket("**/api/live", (socket) => {
            connected = true;
            socket.send(JSON.stringify(snapshot));
          });
          item.stints = [summarizeStint(stint)];
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          await expect.poll(() => connected).toBe(true);
          const dock = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
          const body = dock.locator("[data-plan-scroll]");
          const toggle = () => dock.getByRole("button", { name: t.conversation.collapsePlan });
          const timeline = page.locator(`[aria-label="${t.conversation.title}"]`);
          const composer = page.getByRole("group", { name: t.conversation.reply, exact: true });
          await expect(toggle()).toHaveAttribute("aria-expanded", "true");
          const composerBox = await composer.boundingBox();
          expect(
            composerBox &&
              composerBox.y >= 0 &&
              composerBox.y + composerBox.height <= (width === 1024 ? 640 : 900),
          ).toBeTruthy();
          if (length === "short") await expect(timeline).toBeVisible();
          else {
            await expect(timeline).toHaveAttribute("aria-hidden", "true");
            await expect(timeline).toHaveAttribute("inert", "");
          }
          for (const size of ["expanded", "compact"] as const) {
            await expect
              .poll(() => body.evaluate((node) => node.scrollHeight > node.clientHeight))
              .toBe(length === "long");
            expect(
              await body.evaluate((node) => {
                const footer = node.closest("footer");
                for (
                  let parent = node.parentElement;
                  parent && parent !== footer;
                  parent = parent.parentElement
                ) {
                  const overflow = getComputedStyle(parent).overflowY;
                  if (
                    (overflow === "auto" || overflow === "scroll") &&
                    parent.scrollHeight > parent.clientHeight
                  )
                    return false;
                }
                return true;
              }),
            ).toBe(true);
            if (length === "long") {
              await body.evaluate((node) => {
                node.scrollTop = 0;
              });
              await body.focus();
              await page.keyboard.press("PageDown");
              await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
            }
            await assertLayout(page);
            await page.screenshot({
              path: info.outputPath(`${length}-${size}-${language}-${width}-${scheme}.png`),
            });
            if (size === "expanded") {
              // Reach the toggle using Tab, then activate it with Enter.
              await page.keyboard.press("Tab");
              for (
                let i = 0;
                i < 100 && !(await toggle().evaluate((node) => node === document.activeElement));
                i++
              )
                await page.keyboard.press("Tab");
              await expect(toggle()).toBeFocused();
              await page.keyboard.press("Enter");
              await expect(
                dock.getByRole("button", { name: t.conversation.expandPlan }),
              ).toHaveAttribute("aria-expanded", "false");
              await expect(timeline).toBeVisible();
            }
          }
          await dock.getByRole("button", { name: t.conversation.expandPlan }).click();
          await expect(toggle()).toHaveAttribute("aria-expanded", "true");
          await dock.getByRole("button", { name: t.conversation.revise, exact: true }).click();
          const revision = dock.getByRole("textbox", { name: t.conversation.revisePlaceholder });
          await expect(revision).toBeFocused();
          await assertLayout(page);
          await toggle().click();
          await expect(revision).toBeVisible();
          await assertLayout(page);
        });
      }
    }
  }
}
