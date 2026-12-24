// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 390])
    for (const moved of [true, false])
      test(`gate start ${language} ${width} moved ${moved}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "review";
        item.column = "review";
        item.stages = {};
        item.activeStint = null;
        snapshot.attentionItems = [];
        const review = {
          ...active,
          id: "review",
          stage: "review",
          ticket: null,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          events: [],
          checkpointCommit: "a".repeat(40),
          findings: { commit: "a".repeat(40), findings: [] },
        };
        item.stints = [summarizeStint(review)];
        item.reviewRound = moved
          ? { phase: "waiting", automatic: true, reason: "checkpoint-moved" }
          : undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/stints/*", (route) => route.fulfill({ json: { stint: review } }));
        await page.route("**/api/work-items/*/close-stage", (route) =>
          route.fulfill({
            json: {
              stage: "review",
              nextStage: "ship",
              blockers: [],
              proposals: [],
              unresolved: null,
              requirements: [],
            },
          }),
        );
        let calls = 0;
        await page.route("**/api/work-items/*/review-current", (route) => {
          calls++;
          return route.fulfill({ status: 202, json: {} });
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const card = page.locator("[data-gate-card]");
        await expect(card).toBeVisible();
        const action = card.getByRole("button", {
          name: moved
            ? t.conversation.nextStart.reviewCurrent
            : t.conversation.startStage(t.workflows.feature.stages.review),
        });
        await expect(action).toBeVisible();
        await page.screenshot({ path: info.outputPath("gate.png") });
        if (moved) {
          await action.click();
          expect(calls).toBe(1);
        }
        const composer = page.locator("[data-composer-footer]");
        await expect(composer).toBeVisible();
        const box = await composer.boundingBox();
        const buttons = await page.locator(".drawer-footer button").all();
        for (const button of buttons) {
          const bounds = await button.boundingBox();
          if (bounds && box && bounds.y > box.y + box.height)
            throw new Error("Button below composer");
        }
      });
