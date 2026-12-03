// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { questionsFromSchema, summarizeStint, type StintEvent } from "@stintwork/core";
import { codexSchema, claudeSchema } from "../../server/test/question-schemas";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { fixtureEvents } from "./timeline.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`questions and plan with large timeline ${width}px ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const request = (
          id: string,
          schema: typeof codexSchema | typeof claudeSchema,
        ): StintEvent => ({
          type: "question_request",
          requestId: id,
          message: "Please choose",
          schema,
          questions: questionsFromSchema(schema),
        });
        const events: StintEvent[] = [
          ...fixtureEvents().filter((event) => event.type !== "permission_request"),
          {
            type: "permission_request",
            requestId: "plan",
            toolCallId: "plan-tool",
            title: "Implement this plan?",
            kind: "switch_mode",
            details: JSON.stringify({ rawInput: { plan: "# Plan\nEdit the fixture." } }),
            automatic: false,
            options: [
              { optionId: "implement_plan", name: "Implement", kind: "allow_once" },
              { optionId: "revise_plan", name: "Revise", kind: "reject_once" },
            ],
          },
          request("codex", codexSchema),
          request("claude", claudeSchema),
        ];
        const active = {
          ...recoveryStint("resumed"),
          id: "large-live",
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
        const working = conversation.locator("[data-working-row]");
        await expect(working).toBeVisible();
        const questionRow = conversation
          .getByText(`${t.conversation.inputRequested} · Please choose`)
          .first();
        await expect(questionRow).toBeVisible();
        expect((await working.boundingBox())?.y).toBeLessThan(
          (await questionRow.boundingBox())?.y ?? 0,
        );
        const area = page.getByRole("region", { name: t.conversation.requests });
        await expect(area.getByText("Echo my answers (Recommended)")).toBeVisible();
        const composer = page.getByRole("group", { name: t.conversation.reply });
        await expect(composer.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
        await expect(composer.getByRole("button", { name: t.conversation.submit })).toBeDisabled();
        await expect(composer.getByRole("button", { name: t.conversation.stopTurn })).toBeVisible();
        await expect(area.getByRole("textbox")).toHaveCount(0);
        await expect(composer.getByRole("textbox")).toHaveAttribute(
          "placeholder",
          t.conversation.chooseOption,
        );
        await area.getByRole("radio", { name: t.conversation.other }).check();
        await composer.getByRole("textbox").fill("Custom answer");
        await expect(composer.getByRole("textbox")).toHaveValue("Custom answer");
        await expect(area.locator("kbd").first()).toHaveText("1");
        await area.getByRole("radio", { name: "Echo my answers (Recommended)" }).focus();
        await page.keyboard.press("Space");
        await expect(
          area.getByRole("radio", { name: "Echo my answers (Recommended)" }),
        ).toBeChecked();
        await page.screenshot({
          path: info.outputPath(`codex-${language}-${width}-${scheme}.png`),
        });
        await area.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(area.getByText("Option A", { exact: true })).toBeVisible();
        await expect(area.getByRole("radio", { name: "Option A", exact: true })).toBeVisible();
        await page.screenshot({
          path: info.outputPath(`claude-${language}-${width}-${scheme}.png`),
        });
        await area.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(area.getByText("Edit the fixture.")).toBeVisible();
        await page.screenshot({ path: info.outputPath(`plan-${language}-${width}-${scheme}.png`) });
        await assertLayout(page);
      });
    }
  }
}
