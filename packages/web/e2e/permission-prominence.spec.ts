// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint, type StintEvent } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryPermission, recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    test(`permission prominence ${language} ${width}`, async ({ page }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await stubLanguagePreference(page, language);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      const events: StintEvent[] = [];
      for (let i = 0; i < 20; i++) {
        const id = `command-${i}`;
        events.push({
          type: "tool_call",
          toolCallId: id,
          kind: "execute",
          command: `printf ${id}`,
          status: "completed",
        });
        if (i === 1 || i === 3 || i === 18) {
          const request = {
            ...recoveryPermission("live"),
            requestId: id,
            logicalRequestId: id,
            toolCallId: id,
            details: JSON.stringify({ rawInput: { command: `printf ${id}` } }),
          };
          events.push(request);
          if (i !== 18)
            events.push(
              {
                type: "permission",
                requestId: id,
                attemptId: request.attemptId,
                toolCallId: id,
                title: request.title,
                kind: request.kind,
                automatic: false,
                decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
              },
              {
                type: "permission_delivery",
                requestId: id,
                attemptId: request.attemptId,
                outcome: "written",
              },
            );
        }
      }
      const active = {
        ...recoveryStint("resumed"),
        id: "permission-prominence",
        workItem: item.slug,
        waiting: true,
        events,
      };
      item.activeStint = active;
      item.stints = [summarizeStint(active)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const conversation = page.getByRole("region", { name: t.conversation.title });
      const group = conversation.locator("[data-work-group]");
      const pending = conversation.locator('[data-permission-id="command-18"]');
      await expect(group).toHaveCount(1);
      await expect(group.locator(":scope > button")).toHaveAttribute("aria-expanded", "false");
      await expect(pending).toBeVisible();
      expect(
        await group.evaluate(
          (node, target) =>
            Boolean(
              node.compareDocumentPosition(target as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
            ),
          await pending.elementHandle(),
        ),
      ).toBe(true);
      await expect(conversation.locator("[data-permission-answer]")).toHaveCount(0);
      await group.locator(":scope > button").click();
      for (const i of [1, 3]) {
        const command = group.getByRole("button", { name: `printf command-${i}`, exact: true });
        await expect(command).toHaveCount(1);
        await command.click();
      }
      await expect(group.locator("[data-permission-answer]")).toHaveCount(2);
      await expect(group.locator("[data-permission-answer]").first()).toHaveText(
        `${t.needsYou.allowOnce} · ${t.conversation.developer}`,
      );
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("permission-prominence.png") });
    });
  }
}
