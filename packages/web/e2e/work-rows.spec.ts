// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    for (const scheme of ["light", "dark"] as const) {
      test(`work rows ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const command = `printf ${"long-command-".repeat(20)}`;
        const active = {
          ...recoveryStint("resumed"),
          id: "work-rows",
          workItem: item.slug,
          waiting: true,
          events: [
            {
              type: "conversation_state" as const,
              state: "working" as const,
              at: "2026-01-01T10:00:00Z",
            },
            {
              type: "tool_call" as const,
              toolCallId: "command",
              kind: "execute",
              command,
              output: "command output",
              at: "2026-01-01T10:00:01Z",
            },
            { type: "message" as const, id: "answer", text: "Command finished" },
            {
              type: "conversation_state" as const,
              state: "waiting" as const,
              at: "2026-01-01T10:00:02Z",
            },
          ],
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await conversation
          .getByRole("button", { name: new RegExp(t.timeline.workedFor("2")) })
          .click();
        const row = conversation.getByRole("button", { name: command });
        await row.focus();
        await page.keyboard.press("Enter");
        await expect(conversation.getByText("command output")).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("command-output.png") });
        await page.keyboard.press("Enter");
        await expect(row).toHaveAttribute("aria-expanded", "false");
        await page.screenshot({ path: info.outputPath("command-collapsed.png") });
      });
      test(`running work rows ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const active = {
          ...recoveryStint("resumed"),
          id: "running-rows",
          workItem: item.slug,
          waiting: false,
          events: [
            {
              type: "conversation_state" as const,
              state: "working" as const,
              at: "2026-01-01T10:00:00Z",
            },
            {
              type: "plan" as const,
              id: "tasks",
              entries: [
                { content: "Inspect", priority: "medium" as const, status: "in_progress" as const },
              ],
            },
            {
              type: "tool_call" as const,
              toolCallId: "read-a",
              kind: "read",
              locations: [{ path: "server/a.ts" }],
            },
            {
              type: "tool_call" as const,
              toolCallId: "read-b",
              kind: "read",
              locations: [{ path: "server/b.ts" }],
            },
            {
              type: "tool_call" as const,
              toolCallId: "command",
              kind: "execute",
              command: "pnpm test",
              status: "in_progress" as const,
            },
          ],
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(conversation.locator("[data-working-row]")).toContainText(
          language === "en" ? "Working for" : "正在工作",
        );
        await expect(
          conversation.getByRole("button", { name: t.timeline.showRunSteps(3) }),
        ).toContainText(t.timeline.runningCommand("pnpm"));
        await expect(
          conversation.getByRole("button", { name: `${t.timeline.tasks(0, 1)} · Inspect` }),
        ).toBeVisible();
        await conversation
          .getByRole("button", { name: t.timeline.showRunSteps(3), exact: true })
          .click();
        const reads = conversation.getByRole("button", { name: t.timeline.read(2) });
        await reads.focus();
        await page.keyboard.press("Enter");
        await expect(
          conversation.getByRole("button", { name: t.timeline.readFile("server/a.ts") }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("running-reads.png") });
        await reads.focus();
        await page.keyboard.press("Enter");
        await expect(reads).toHaveAttribute("aria-expanded", "false");
      });
    }
  }
}
