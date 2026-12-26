// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoverySnapshot } from "../src/recovery-test-fixtures";
import { largeRequestFixture } from "./requests.fixture";
import { checksLine, openChecksLine } from "./support/checks-line";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    for (const colorScheme of ["light", "dark"] as const) {
      for (const status of ["passed", "running", "failed"] as const) {
        test(`retry ${status} ${language} ${width} ${colorScheme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
          await stubLanguagePreference(page, language);
          const snapshot = recoverySnapshot();
          const item = snapshot.workItems[0];
          const commit = "a".repeat(40);
          item.headCommit = commit;
          const result = {
            name: "Test",
            command: "test",
            commit,
            status,
            durationMs: 10,
            outputExcerpt: "first output",
            outputLength: 12,
            executionId: "checks",
            retry: {
              command: "test:failed",
              status,
              durationMs: 20,
              firstDurationMs: 10,
              outputExcerpt: "retry output",
              outputLength: 12,
            },
          };
          item.checks = [result];
          item.latestCheckExecution = {
            id: "checks",
            workItem: item.slug,
            commit,
            startedAt: "2026-10-26T11:00:00Z",
            endedAt: status === "running" ? null : "2026-10-26T11:00:05Z",
            results: [result],
          };
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.route("**/checks/output?*", (route) =>
            route.fulfill({
              body:
                new URL(route.request().url()).searchParams.get("attempt") === "retry"
                  ? "retry output"
                  : "first output",
            }),
          );
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.goto("/?view=pipeline&item=recovery");
          const conversation = page.getByRole("region", { name: t.conversation.title });
          const line = checksLine(conversation);
          if (status !== "failed")
            await expect(line).toContainText(
              status === "passed" ? t.review.checks.passedOnRetry : t.review.checks.retrying,
            );
          if (status === "running" && width === 390) {
            const text = line.locator("[data-checks-line]");
            const chevron = line.locator("svg").last();
            const [textBox, chevronBox] = await Promise.all([
              text.boundingBox(),
              chevron.boundingBox(),
            ]);
            expect(textBox).not.toBeNull();
            expect(chevronBox).not.toBeNull();
            expect(textBox!.x + textBox!.width).toBeLessThanOrEqual(chevronBox!.x);
          }
          const list = await openChecksLine(conversation, t.review.checks.latest);
          await expect(list).toContainText(
            status === "passed"
              ? t.review.checks.passedOnRetry
              : status === "running"
                ? t.review.checks.retrying
                : t.review.checks.retryFailed,
          );
          await list.getByRole("button", { name: t.review.checks.commandOutput("Test") }).click();
          await expect(list).toContainText(t.review.checks.firstRun);
          await expect(list).toContainText(t.review.checks.retry);
          await expect(list).toContainText("first output");
          await expect(list).toContainText("retry output");
          await expect
            .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
            .toBe(true);
          await page.screenshot({ path: info.outputPath("retry.png") });
        });
      }
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 390]) {
    for (const status of ["passed", "failed"] as const) {
      test(`review gate retry ${status} ${language} ${width}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        const commit = "a".repeat(40);
        item.workflow = "feature";
        item.stage = "review";
        item.column = "review";
        item.stages = {};
        item.activeStint = null;
        item.headCommit = commit;
        item.reviewDecisions = [];
        item.riskyPaths = [];
        item.memoryProposals = [];
        item.reviewRound = { phase: "waiting", automatic: false, automaticFixes: 0 };
        item.stints = [
          summarizeStint({
            ...active,
            id: "review-stint",
            stage: "review",
            ticket: null,
            status: "finished",
            waiting: false,
            startedAt: "2026-10-26T10:59:00Z",
            endedAt: "2026-10-26T11:00:00Z",
            checkpointCommit: commit,
            events: [],
            handoff: {
              stint: "review-stint",
              agent: active.agent,
              stoppedAt: "Done",
              unresolved: "None",
              nextStep: "Ship",
            },
            findings: { commit, findings: [] },
          }),
        ];
        const result = {
          name: "Test",
          command: "test",
          commit,
          status,
          durationMs: 10,
          outputExcerpt: "first failure",
          retry: {
            command: "test:failed",
            status,
            durationMs: 10,
            firstDurationMs: 10,
            outputExcerpt: "retry failure",
            outputLength: 13,
          },
        };
        item.checkCommands = [{ name: "Test", command: "test" }];
        item.checks = [result];
        item.checkExecution = null;
        snapshot.attentionItems = [];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.route("**/api/work-items/*/close-stage", (route) =>
          route.fulfill({
            json: {
              stage: "review",
              nextStage: "ship",
              blockers: [],
              canClose: true,
              proposals: [],
              unresolved: null,
              requirements: [
                {
                  id: "checks",
                  ready: status === "passed",
                  label:
                    status === "passed"
                      ? { text: "Checks passing", code: "gate.checksPassing" }
                      : {
                          text: "Checks failed: Test",
                          code: "gate.checksFailedNames",
                          params: { names: "Test" },
                        },
                  action: { text: "Run checks", code: "gate.runChecks" },
                },
              ],
            },
          }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const card = page.locator("[data-gate-card]");
        await expect(card).toBeVisible();
        if (status === "passed") {
          await expect(card).toContainText(t.review.checks.passedOnRetry);
        } else {
          await card.getByRole("button", { name: t.conversation.closeStage.approveFailed }).click();
          const dialog = page.getByRole("dialog");
          await expect(dialog).toContainText("retry failure");
          await expect(dialog).toContainText(t.review.checks.retryFailed);
        }
        await page.screenshot({ path: info.outputPath(`review-retry-${status}.png`) });
      });
    }
  }
}
