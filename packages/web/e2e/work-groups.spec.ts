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
    for (const scenario of ["failed", "recovered", "live"] as const) {
      const live = scenario === "live";
      test(`work group ${language} ${width} ${scenario}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 800 });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const commands = Array.from({ length: 20 }, (_, i) => ({
          type: "tool_call" as const,
          toolCallId: `command-${i}`,
          kind: "execute",
          command: `printf command-${i}`,
          status:
            i === 0 && scenario === "recovered"
              ? ("failed" as const)
              : i === 19 && scenario !== "recovered"
                ? live
                  ? ("in_progress" as const)
                  : ("failed" as const)
                : ("completed" as const),
        }));
        const active = {
          ...recoveryStint("resumed"),
          id: "work-groups",
          workItem: item.slug,
          waiting: !live,
          events: [
            {
              type: "conversation_state" as const,
              state: "working" as const,
              at: "2026-01-01T10:00:00Z",
            },
            ...commands,
            ...(!live
              ? [
                  { type: "message" as const, id: "answer", text: "Done" },
                  {
                    type: "conversation_state" as const,
                    state: "waiting" as const,
                    at: "2026-01-01T10:00:02Z",
                  },
                ]
              : []),
          ],
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        if (!live)
          await conversation
            .getByRole("button", { name: new RegExp(t.timeline.workedFor("2")) })
            .click();
        const group = conversation.locator("[data-work-group]");
        const toggle = group.locator(":scope > button");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(group.getByRole("button")).toHaveCount(1);
        if (live) await expect(toggle).toHaveAccessibleName(t.timeline.showRunSteps(20));
        else if (scenario === "failed") {
          await expect(toggle).toHaveAccessibleName(new RegExp(t.timeline.lastCommandError));
          await expect(toggle.locator("svg").first()).toHaveClass(/text-destructive/);
        } else {
          await expect(toggle).not.toHaveAccessibleName(new RegExp(t.timeline.lastCommandError));
          await expect(toggle.locator("svg").first()).not.toHaveClass(/text-destructive/);
        }
        await toggle.click();
        await expect(group.getByRole("button", { name: "printf command-0" })).toBeVisible();
        if (live) {
          await expect(
            group.getByRole("button", { name: t.timeline.showRunSteps(20) }),
          ).toHaveCount(1);
          await expect(
            group.getByRole("button", { name: "printf command-19", exact: true }),
          ).toHaveCount(1);
        }
        await assertLayout(page);
        await toggle.focus();
        await page.keyboard.press("Enter");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await page.keyboard.press("Space");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await toggle.click();
        await expect(group.getByRole("button")).toHaveCount(1);
        await assertLayout(page);
      });
    }
  }
}
