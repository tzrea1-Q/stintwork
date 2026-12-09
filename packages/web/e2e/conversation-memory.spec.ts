// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { finishRequestPanel, requestPanelFixture } from "./requests.fixture";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});
for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`memory choices are recorded in stage close at ${width}px ${language}`, async ({
      page,
    }, info) => {
      const t = language === "en" ? en : zhCN;
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const { snapshot, pending } = requestPanelFixture();
      const stint = finishRequestPanel(snapshot, pending);
      const item = snapshot.workItems[0];
      const proposals = [
        {
          path: "GLOSSARY.md",
          kind: "modified",
          hash: "a".repeat(64),
          before: "# Old glossary",
          after: "# New glossary",
        },
        {
          path: "docs/adr/new.md",
          kind: "added",
          hash: "b".repeat(64),
          before: null,
          after: "# New decision",
        },
      ];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      await page.route("**/api/stints/panel", (route) => route.fulfill({ json: { stint } }));
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      let decision: unknown;
      await page.route("**/api/work-items/recovery/close-stage", (route) => {
        if (route.request().method() === "GET")
          return route.fulfill({
            json: { proposals, blockers: [], unresolved: "Long unresolved question." },
          });
        decision = route.request().postDataJSON();
        item.stage = "spec";
        item.column = "spec";
        item.memoryProposals = [];
        return route.fulfill({ json: { stage: "spec" } });
      });
      await page.goto("/?view=pipeline&item=recovery");
      await page
        .getByRole("region", { name: t.conversation.requests })
        .getByRole("button", {
          name: new RegExp(t.conversation.closeStage.title(language === "en" ? "Spec" : "规格")),
        })
        .click();
      const card = page.getByRole("region", {
        name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
      });
      await expect(card).toBeVisible();
      await expect(card.getByRole("checkbox", { name: /GLOSSARY/ })).toBeChecked();
      await card.getByRole("checkbox", { name: /docs\/adr/ }).uncheck();
      await expect(card.getByText(t.conversation.closeStage.warning)).toBeVisible();
      for (const [path, heading] of [
        ["GLOSSARY.md", "New glossary"],
        ["docs/adr/new.md", "New decision"],
      ]) {
        const file = card.getByRole("button", { name: new RegExp(path) });
        await file.click();
        await card.getByRole("button", { name: t.conversation.closeStage.preview }).click();
        await expect(card.getByRole("heading", { name: heading })).toBeVisible();
        await file.focus();
        await page.keyboard.press("Enter");
        await expect(file).toBeFocused();
      }
      await assertLayout(page);
      await page.screenshot({ path: info.outputPath("memory-proposals.png") });
      await card
        .getByRole("button", {
          name: t.conversation.closeStage.confirmApprove,
        })
        .click();
      await expect
        .poll(() => decision)
        .toEqual({
          decisions: { "docs/adr/new.md": "reject" },
          previewHashes: { "GLOSSARY.md": "a".repeat(64), "docs/adr/new.md": "b".repeat(64) },
          unresolvedConfirmed: true,
          confirmedUnresolved: "Long unresolved question.",
        });
    });
  }
}
