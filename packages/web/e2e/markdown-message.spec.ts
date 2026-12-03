// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint, type StintEvent } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`finished Markdown ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript((language) => {
          localStorage.setItem("stintwork.language", language);
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText: async () => {} },
          });
        }, language);
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const markdown = `## Result\n\n\`\`\`ts\nconst value = "${"long-content-".repeat(30)}";\n\`\`\`\n\n| Name | Value |\n| --- | --- |\n| first | result |`;
        const events: StintEvent[] = [
          ...fixtureEvents().filter(
            (event) =>
              event.type !== "permission_request" &&
              event.type !== "conversation_state" &&
              event.type !== "developer_message",
          ),
          { type: "message", id: "markdown-final", text: markdown, at: "2026-12-03T18:35:00Z" },
          { type: "conversation_state", state: "waiting", at: "2026-12-03T18:35:01Z" },
        ];
        const active = {
          ...recoveryStint("resumed"),
          id: "markdown",
          workItem: item.slug,
          waiting: true,
          events,
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const message = page
          .locator(".stint-event-message")
          .filter({ has: page.getByRole("heading", { name: "Result" }) });
        await expect(message).toBeVisible();
        await expect(message.locator('code[data-highlighted="true"]')).toBeVisible();
        await expect(message.getByText("ts", { exact: true })).toBeVisible();
        const wrap = message.getByRole("button", { name: t.wrapCode });
        await wrap.focus();
        await page.keyboard.press("Enter");
        await expect(message.getByRole("region", { name: t.codeBlock })).toHaveClass(
          /whitespace-pre-wrap/,
        );
        await message.getByRole("button", { name: t.copyCode }).click();
        await message.getByRole("button", { name: t.copyTable }).click();
        const table = message.getByRole("table");
        await expect(table).toBeVisible();
        await expect(table.locator("td").first()).toHaveCSS("border-left-width", "0px");
        await expect(table.locator("tr").first()).toHaveCSS("border-bottom-width", "1px");
        await expect(message.getByRole("button", { name: t.timeline.copyMessage })).toBeVisible();
        await expect(message.locator('time[datetime="2026-12-03T18:35:00Z"]')).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("finished-markdown.png") });
      });
    }
  }
}
