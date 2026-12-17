// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      for (const scenario of ["approve", "blocker", "retry", "inline"] as const)
        test(`Review banner ${scenario} ${language} ${width} ${scheme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.addInitScript(
            (theme) => localStorage.setItem("stintwork.theme", theme),
            scheme,
          );
          await stubLanguagePreference(page, language);
          const { snapshot, active } = largeRequestFixture();
          const item = snapshot.workItems[0];
          item.workflow = "feature";
          item.stage = "review";
          item.column = "review";
          item.stages = {};
          item.activeStint = null;
          item.stints = [
            summarizeStint({
              ...active,
              id: "review-stint",
              stage: "review",
              ticket: null,
              status: "finished",
              waiting: false,
              endedAt: "2026-10-26T11:00:00Z",
              checkpointCommit: "a".repeat(40),
              events: [],
              handoff: {
                stint: "review-stint",
                agent: active.agent,
                stoppedAt: "Done",
                unresolved: "None",
                nextStep: language === "en" ? "Review the findings." : "请审查这些发现。",
              },
              findings: { commit: "a".repeat(40), findings: [] },
            }),
          ];
          snapshot.attentionItems = [];
          let checksReady = scenario !== "blocker" && scenario !== "inline";
          let checkRuns = 0;
          let attempts = 0;
          const condition = () => ({
            id: "checks",
            ready: checksReady,
            label: { text: "Every configured check passing", code: "gate.checksPassing" },
            action: {
              text: "Run all configured checks and fix failures before checking again.",
              code: "gate.runChecks",
            },
          });
          const progress = {
            decisions: {},
            unresolvedConfirmed: false,
            steps: [
              { id: "handoff", status: "done" },
              { id: "checkpoint", status: "done" },
              { id: "memory", status: "done" },
              { id: "approval", status: "failed", error: "approval-failed" },
            ],
          };
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.route("**/api/work-items/*/checks", (route) => {
            checkRuns++;
            checksReady = true;
            return route.fulfill({ status: 202, json: { execution: {} } });
          });
          await page.route("**/api/work-items/*/close-stage", (route) => {
            if (route.request().method() === "POST") {
              attempts++;
              if (scenario === "retry" && attempts === 1)
                return route.fulfill({
                  status: 409,
                  json: {
                    code: "approval-failed",
                    progress,
                    reason: "Run all configured checks and fix failures before checking again.",
                    conditions: [
                      {
                        id: "checks",
                        ready: false,
                        label: "Every configured check passing",
                        labelMessage: { code: "gate.checksPassing" },
                        action: "Run all configured checks and fix failures before checking again.",
                        actionMessage: { code: "gate.runChecks" },
                      },
                    ],
                  },
                });
              return route.fulfill({ json: { stage: "ship" } });
            }
            return route.fulfill({
              json: {
                stage: "review",
                nextStage: "ship",
                blockers: [],
                canClose: true,
                proposals: [],
                unresolved: null,
                requirements: [condition()],
                ...(scenario === "retry" && attempts ? { progress } : {}),
              },
            });
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const area = page.getByRole("region", { name: t.conversation.requests });
          if (scenario === "inline") {
            const approve = area.getByRole("button", {
              name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
            });
            await expect(approve).toBeDisabled();
            await expect(area.getByText(t.conversation.closeStage.checksMissing)).toBeVisible();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("review-inline-blocked.png") });
            const run = area.getByRole("button", { name: t.review.checks.run });
            await run.focus();
            await page.keyboard.press("Enter");
            await expect.poll(() => checkRuns).toBe(1);
            await expect(approve).toBeEnabled();
            await approve.focus();
            await page.keyboard.press("Enter");
            await expect.poll(() => attempts).toBe(1);
            return;
          }
          await area
            .getByRole("button", {
              name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
            })
            .click();
          const card = area.getByRole("region", {
            name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          await expect(card.getByText(t.conversation.closeStage.reviewEvidence)).toBeVisible();
          if (scenario === "blocker") {
            await expect(card.getByText(t.conversation.closeStage.checksMissing)).toBeVisible();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
            await card.getByRole("button", { name: t.review.checks.run }).click();
            await expect.poll(() => checkRuns).toBe(1);
            await expect(card.getByText(t.conversation.closeStage.checksMissing)).toBeHidden();
          }
          await assertLayout(page);
          if (scenario === "approve")
            await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
          const approve = card.getByRole("button", {
            name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          await approve.focus();
          await page.keyboard.press("Enter");
          if (scenario === "retry") {
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.retry }),
            ).toBeVisible();
            const refusal = card
              .getByRole("alert")
              .filter({ hasText: t.coreText["gate.runChecks"] });
            await expect(refusal).toContainText(t.coreText["gate.checksPassing"]);
            await expect(refusal).toContainText(t.coreText["gate.runChecks"]);
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
            await card.getByRole("button", { name: t.conversation.closeStage.retry }).click();
          }
          await expect.poll(() => attempts).toBe(scenario === "retry" ? 2 : 1);
        });
