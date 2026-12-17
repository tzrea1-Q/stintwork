// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogBrief, dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
import { fixtureEvents } from "./timeline.fixture";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const colorScheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`creation and brief ${language} ${width} ${colorScheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        const snapshot = structuredClone(dialogSnapshot);
        const stint = {
          ...recoveryStint("resumed"),
          id: "large-timeline",
          workItem: snapshot.workItems[0].slug,
          status: "finished" as const,
          endedAt: "2026-12-02T10:00:00Z",
          events: fixtureEvents(),
        };
        snapshot.workItems[0].stints = [summarizeStint(stint)];
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/large-timeline", (route) =>
          route.fulfill({ json: { stint } }),
        );
        await page.route("**/api/agents", (route) =>
          route.fulfill({ json: { agents: [codexProfile] } }),
        );
        await page.route("**/brief-preview", (route) =>
          route.fulfill({
            json: {
              ...dialogBrief,
              prompt: dialogBrief.prompt,
              agent: "codex",
            },
          }),
        );
        await page.route("**/api/work-items/preview", (route) =>
          route.fulfill({
            json: { slug: route.request().postDataJSON().slug ?? "xiu-fu-deng-lu" },
          }),
        );
        await page.goto("/?view=pipeline");
        await page.getByRole("button", { name: t.board.createWorkItem }).click();
        const create = page.getByRole("dialog", { name: t.planning.create.title });
        await create.getByRole("textbox", { name: t.planning.create.titleLabel }).fill("修复登录");
        await expect(create.getByText(".scratch/xiu-fu-deng-lu/", { exact: true })).toBeVisible();
        await create.getByRole("button", { name: t.slugInput.edit }).click();
        const folder = create.getByRole("textbox", { name: t.slugInput.label });
        await folder.fill("invalid folder");
        await expect(folder).toHaveAttribute("aria-invalid", "true");
        await expect(folder).toHaveAccessibleDescription(t.slugInput.hint);
        await expect(create.getByText(t.slugInput.invalid)).toBeVisible();
        await folder.fill("fix-login");
        await expect(
          create.getByRole("button", { name: t.planning.create.submit, exact: true }),
        ).toBeEnabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("creation.png") });
        await page.keyboard.press("Escape");
        await page.goto("/?view=pipeline&item=dialog-item");
        await page
          .getByRole("button", { name: /^(Start(?: .+)? stint|开始.* Stint)$/ })
          .first()
          .click();
        const preview = page.getByRole("dialog", { name: t.stints.briefPreview });
        await expect(
          preview.getByText(snapshot.workItems[0].title, { exact: false }),
        ).toBeVisible();
        const prompt = preview.locator("details").filter({ hasText: t.stints.fullPrompt });
        await expect(prompt).not.toHaveAttribute("open");
        await prompt.locator("summary").focus();
        await page.keyboard.press("Enter");
        await expect(prompt).toHaveAttribute("open", "");
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("brief.png") });
      });
    }
  }
}
