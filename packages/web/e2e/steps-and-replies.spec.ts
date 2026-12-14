// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { mergeStintEvent, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`steps and replies ${language} ${width} ${scheme}`, async ({ page }, info) => {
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
        let events = fixtureEvents();
        for (const event of [
          { type: "conversation_state" as const, state: "working" as const },
          {
            type: "plan" as const,
            id: "scene-plan",
            entries: [
              {
                content: "Scene task",
                priority: "medium" as const,
                status: "in_progress" as const,
              },
            ],
          },
          {
            type: "tool_call" as const,
            toolCallId: "read-a",
            kind: "read",
            locations: [{ path: "src/a.ts" }],
          },
          {
            type: "tool_call" as const,
            toolCallId: "read-b",
            kind: "read",
            locations: [{ path: "src/b.ts" }],
          },
          {
            type: "tool_call" as const,
            toolCallId: "scene-command",
            kind: "execute",
            command: "printf scene",
            output: "Long output ".repeat(100),
          },
          {
            type: "file_edit" as const,
            toolCallId: "scene-edit",
            path: "src/scene.ts",
            oldText: "before\n",
            newText: "after\n",
          },
          { type: "message" as const, id: "scene-answer", text: "Scene answer" },
        ])
          events = mergeStintEvent(events, event);
        const active = {
          ...recoveryStint("resumed"),
          id: "steps-scene",
          workItem: item.slug,
          events,
          waiting: false,
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(conversation.getByText("Scene answer")).toBeVisible();
        const group = conversation
          .getByRole("button", {
            name: `${t.timeline.execute(100)}${t.timeline.groupSeparator}${language === "en" ? t.timeline.edit(100).toLowerCase() : t.timeline.edit(100)}`,
            exact: true,
          })
          .first();
        const message = conversation.getByText("Message 100 continued", { exact: true });
        const permission = page
          .getByRole("region", { name: t.conversation.requests })
          .locator("[data-permission-id]");
        const groupBox = await group.boundingBox();
        const messageBox = await message.boundingBox();
        const labelBox = await group.locator(":scope > span").boundingBox();
        const chevronBox = await group.locator(":scope > svg").boundingBox();
        expect(
          groupBox && messageBox && labelBox && chevronBox && (await permission.boundingBox()),
        ).toBeTruthy();
        if (!groupBox || !messageBox || !labelBox || !chevronBox)
          throw new Error("Missing timeline geometry");
        expect(Math.abs(messageBox.x - groupBox.x)).toBeLessThanOrEqual(1);
        expect(messageBox.y - (groupBox.y + groupBox.height)).toBeGreaterThanOrEqual(7);
        expect(chevronBox.x - (labelBox.x + labelBox.width)).toBeLessThanOrEqual(5);
        await expect(
          permission.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
        ).toBeVisible();
        await expect(group).toHaveCSS("border-bottom-width", "0px");
        await expect(permission).toHaveCSS("border-bottom-width", "0px");
        const plan = conversation.getByRole("button", {
          name: `${t.timeline.tasks(0, 1)} · Scene task`,
        });
        await plan.focus();
        await expect(plan).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(conversation.getByRole("region", { name: t.stints.stintPlan })).toBeVisible();
        await conversation
          .getByRole("button", {
            name: `${t.timeline.execute(1)}${t.timeline.groupSeparator}${language === "en" ? t.timeline.edit(1).toLowerCase() : t.timeline.edit(1)}${t.timeline.groupOtherSeparator}${t.timeline.otherActions(2)}`,
          })
          .click();
        await expect(conversation.getByText(t.timeline.read(2))).toBeVisible();
        await expect(
          conversation.getByRole("button", { name: t.timeline.readFile("src/a.ts") }),
        ).toBeVisible();
        await expect(
          conversation.getByRole("button", { name: t.timeline.readFile("src/b.ts") }),
        ).toBeVisible();
        await conversation.getByRole("button", { name: "printf scene" }).click();
        await expect(conversation.getByText(/Long output/)).toBeVisible();
        await expect(conversation.getByLabel(t.timeline.diffStats(1, 1))).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("steps-and-replies.png") });
      });
    }
  }
}
