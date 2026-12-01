// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";

import { stubLanguagePreference } from "./support/language-preference";

test.beforeEach(async ({ page }) => {
  await stubLanguagePreference(page);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const unresolved of ["Which format?", "None"]) {
      test(`conversation gate ${language} ${width} ${unresolved}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const stint = {
          ...recoveryStint("resumed"),
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "abcdef0123456789",
          handoff: {
            stint: "recovery-stint",
            agent: "codex" as const,
            stoppedAt: "Finished",
            unresolved,
            nextStep: "Approve",
          },
        };
        const snapshot = recoverySnapshot(stint);
        const item = snapshot.workItems[0];
        item.activeStint = null;
        item.stints = [summarizeStint(stint)];
        item.memoryProposals = [];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/recovery-stint", (route) =>
          route.fulfill({ json: { stint } }),
        );
        const requests: unknown[] = [];
        await page.route("**/api/work-items/recovery/gates/do/approve", (route) => {
          requests.push(route.request().postDataJSON());
          item.stage = "review";
          item.column = "review";
          item.stages.do = {
            approved: {
              by: "Developer",
              at: "2026-10-26T12:00:00Z",
              commit: "abcdef0123456789",
              ...(unresolved === "None" ? {} : { unresolvedConfirmed: true }),
            },
          };
          return route.fulfill({ json: { stage: "review" } });
        });
        await page.goto("/?view=pipeline&item=recovery");
        const gate = page.getByRole("region", {
          name: t.stints.conversationGate(language === "en" ? "Do" : "执行"),
        });
        const approve = gate.getByRole("button", {
          name: t.stints.approve(language === "en" ? "Do" : "执行"),
        });
        await expect(gate).toBeVisible();
        await expect(approve).toBeEnabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("gate.png") });
        await approve.click();
        if (unresolved !== "None") {
          const dialog = page.getByRole("alertdialog");
          await dialog.getByRole("checkbox", { name: t.stints.confirmUnresolved }).check();
          await dialog
            .getByRole("button", { name: t.stints.approve(language === "en" ? "Do" : "执行") })
            .click();
        }
        await expect.poll(() => requests.length).toBe(1);
        expect(requests[0]).toEqual(unresolved === "None" ? {} : { confirmUnresolved: true });
        await page.reload();
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(conversation.getByText(unresolved, { exact: true })).toBeVisible();
        await expect(conversation.getByText(/Developer.*abcdef0/)).toBeVisible();
      });
    }
  }
}
