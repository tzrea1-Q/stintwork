// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint, type StintEvent } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`answered question ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page, language);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const events: StintEvent[] = [
          {
            type: "question_request",
            requestId: "q",
            message: "Codex needs your input to continue.",
            schema: {},
            questions: [
              {
                id: "layout",
                title: "Which layout should the panel use?",
                prompt: "Q1 Layout",
                options: [],
                multiSelect: false,
                allowOther: true,
                required: true,
              },
              {
                id: "layout_note",
                title: "Additional answer or note",
                prompt: "",
                options: [],
                multiSelect: false,
                allowOther: true,
                required: false,
              },
            ],
          },
          {
            type: "question_answer",
            requestId: "q",
            answers: { layout: "Two columns (Recommended)", layout_note: "Use a narrow panel" },
            outcome: "accept",
          },
        ];
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const stint = { ...recoveryStint("resumed"), workItem: item.slug, waiting: false, events };
        item.activeStint = stint;
        item.stints = [summarizeStint(stint)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        let live = false;
        await page.routeWebSocket("**/api/live", (socket) => {
          live = true;
          socket.send(JSON.stringify(snapshot));
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => live).toBe(true);
        const conversation = page.getByRole("region", { name: t.conversation.title, exact: true });
        const row = conversation.getByRole("button", { name: /Which layout should the panel use/ });
        await expect(row).toContainText("Two columns");
        await expect(row).not.toContainText("Recommended");
        await expect(row).not.toContainText(t.conversation.codexNote);
        await expect(row).toContainText("Use a narrow panel");
        await expect(row).toHaveAttribute("aria-expanded", "false");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("collapsed.png") });
        await row.click();
        await expect(row).toHaveAttribute("aria-expanded", "true");
        await expect(conversation.getByText("Use a narrow panel", { exact: true })).toBeVisible();
        await expect(conversation.getByText(t.conversation.codexNote, { exact: true })).toHaveCount(
          0,
        );
        const answer = conversation.getByText("Two columns", { exact: true, selector: "p" });
        await expect(answer.locator("xpath=following-sibling::*[1]")).toHaveText(
          "Use a narrow panel",
        );
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("expanded.png") });
      });
    }
  }
}
