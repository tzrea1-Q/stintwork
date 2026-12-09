// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`ticket sequence ${language} ${width} ${scheme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((theme) => localStorage.setItem("stintwork.theme", theme), scheme);
        await stubLanguagePreference(page, language);
        const stints = [1, 2, 3].map((number) => ({
          ...recoveryStint("resumed"),
          id: `ticket-${number}`,
          stage: "implement",
          ticket: number,
          status: "finished" as const,
          waiting: false,
          recovery: undefined,
          startedAt: `2026-10-26T10:0${number}:00Z`,
          endedAt: `2026-10-26T10:0${number}:30Z`,
          checkpointCommit: `commit${number}`,
          events: [],
          cause:
            number === 1
              ? { stage: "tickets", commit: "approved" }
              : { stage: "implement", ticket: number - 1, commit: `commit${number - 1}` },
          handoff: {
            stint: `ticket-${number}`,
            agent: "codex",
            stoppedAt: "Done",
            unresolved: "None",
            nextStep: "Continue",
          },
        }));
        const snapshot = recoverySnapshot(stints[0]);
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "implement";
        item.column = "implement";
        item.activeStint = null;
        item.nextStageStart = { stage: "review", agent: "codex", willStart: true };
        item.stints = stints.map(summarizeStint);
        item.tickets = [1, 2, 3].map((number) => ({
          number,
          slug: `ticket-${number}`,
          title: `Ticket ${number}`,
          status: "resolved",
          resolved: true,
          blockedBy: [],
          blocked: false,
          comments: [],
          body: "",
          path: `.scratch/recovery/issues/0${number}-ticket.md`,
        }));
        snapshot.attentionItems = [];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/ticket-*", (route) => {
          const id = route.request().url().split("/").at(-1);
          return route.fulfill({ json: { stint: stints.find((entry) => entry.id === id) } });
        });
        await page.route("**/api/work-items/recovery/close-stage", (route) =>
          route.fulfill({
            json: {
              stage: "implement",
              nextStage: "review",
              next: { stage: "review", agent: "codex", willStart: true },
              canClose: true,
              blockers: [],
              proposals: [],
              unresolved: null,
            },
          }),
        );
        await page.goto("/?view=pipeline&item=recovery");
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(
          conversation.getByText(
            t.conversation.nextStart.cause(language === "en" ? "Tickets" : "工单"),
          ),
        ).toBeVisible();
        for (const number of [1, 2]) {
          const cause = conversation.getByText(t.conversation.nextStart.ticketCause(number));
          await expect(cause).toBeVisible();
          await cause.scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath(`ticket-${number + 1}-divider.png`) });
        }
        const divider = conversation
          .getByText(t.conversation.nextStart.ticketCause(1))
          .locator("xpath=ancestor::summary");
        await divider.focus();
        await page.keyboard.press("Enter");
        await expect(divider.locator("..")).toHaveAttribute("open", "");
        const gate = page.getByRole("button", {
          name: new RegExp(
            t.conversation.closeStage.implementationReady.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          ),
        });
        await expect(gate).toBeVisible();
        const approve = page.getByRole("button", {
          name: t.conversation.nextStart.approve(language === "en" ? "Review" : "审查", "Codex"),
        });
        await expect(approve).toBeVisible();
        await gate.scrollIntoViewIfNeeded();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("implement-gate.png") });
      });
    }
  }
}
