// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const theme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      test(`review round ${language} ${width} ${theme}`, async ({ page }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.addInitScript((value) => localStorage.setItem("stintwork.theme", value), theme);
        await stubLanguagePreference(page, language);
        const { snapshot, active } = largeRequestFixture();
        const item = snapshot.workItems[0];
        item.workflow = "feature";
        item.stage = "review";
        item.column = "review";
        item.headCommit = "fix-commit";
        item.stages = {};
        snapshot.attentionItems = [];
        const review = {
          ...active,
          id: "review",
          stage: "review",
          ticket: null,
          status: "finished" as const,
          endedAt: "2026-10-26T11:00:00Z",
          checkpointCommit: "review-commit",
          events: [],
          findings: {
            commit: "review-commit",
            findings: [
              {
                id: "r:1",
                axis: "Standards" as const,
                severity: "major" as const,
                path: "src/a.ts",
                line: 1,
                title: "Validate input",
                body: "Check input",
              },
            ],
          },
        };
        const fix = {
          ...review,
          id: "fix",
          kind: "fix" as const,
          findingIds: ["r:1"],
          findings: undefined,
          startedAt: "2026-10-26T12:00:00Z",
          checkpointCommit: "fix-commit",
          cause: {
            stage: "review",
            commit: "review-commit",
            automaticFix: {
              reviewStintId: "review",
              reportCommit: "review-commit",
              reportDigest: "a".repeat(64),
            },
          },
          handoff: {
            stint: "fix",
            agent: active.agent,
            stoppedAt: "Fixed",
            unresolved: "Needs follow-up",
            nextStep: "Review",
          },
        };
        const reReview = {
          ...review,
          id: "re-review",
          startedAt: "2026-10-26T13:00:00Z",
          checkpointCommit: "fix-commit",
          findings: { ...review.findings, commit: "fix-commit" },
          cause: { stage: "review", commit: "fix-commit", reReview: { fixStintId: "fix" } },
        };
        item.stints = [summarizeStint(review), summarizeStint(fix)];
        item.activeStint = { ...fix, status: "running", endedAt: null };
        item.reviewRound = { phase: "fixing", automatic: true, findings: 1 };
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        await page.route("**/api/stints/*", (route) =>
          route.fulfill({
            json: {
              stint: route.request().url().endsWith("/fix")
                ? fix
                : route.request().url().endsWith("/re-review")
                  ? reReview
                  : review,
            },
          }),
        );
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
                  ready: false,
                  label: { text: "Every configured check passing", code: "gate.checksPassing" },
                  action: { text: "Run checks", code: "gate.runChecks" },
                },
              ],
            },
          }),
        );
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => !!socket).toBe(true);
        const area = page.getByRole("region", { name: t.conversation.requests });
        const startReview = page.getByRole("button", {
          name: t.conversation.startStage(t.workflows.feature.stages.review),
          exact: true,
        });
        await expect(area.getByText(t.conversation.reviewRound.fixing(1, "Codex"))).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("fixing.png") });
        item.activeStint = null;
        item.reviewRound = { phase: "checking", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.reviewRound.checking)).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("checking.png") });
        item.activeStint = { ...reReview, status: "running", endedAt: null };
        item.reviewRound = { phase: "re-reviewing", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.reviewRound.reReviewing("Codex"))).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("re-reviewing.png") });
        item.activeStint = null;
        item.stints = [summarizeStint(review), summarizeStint(fix), summarizeStint(reReview)];
        item.reviewRound = { phase: "waiting", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        const conversation = page.getByRole("region", { name: t.conversation.title });
        await expect(
          conversation.getByRole("button", { name: new RegExp(t.conversation.nextStart.reReview) }),
        ).toBeVisible();
        await expect(conversation.getByText("Validate input").first()).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("waiting-findings.png") });
        item.stints = [summarizeStint(review), summarizeStint(fix)];
        item.reviewRound = {
          phase: "waiting",
          automatic: true,
          findings: 1,
          reason: "fix-unresolved",
          unresolved: "Needs follow-up",
        };
        item.checks = [
          {
            name: "Tests",
            command: "test",
            status: "failed",
            commit: "fix-commit",
            durationMs: 10,
            outputExcerpt: "Failed",
          },
        ];
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.reviewRound.unresolved)).toBeVisible();
        await expect(area.getByText("Needs follow-up")).toBeVisible();
        const open = area.getByRole("button", {
          name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
        });
        await open.focus();
        await page.keyboard.press("Enter");
        await expect(area.getByText(t.conversation.closeStage.checksFailed)).toBeVisible();
        await expect(
          area.getByRole("button", {
            name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          }),
        ).toBeDisabled();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("waiting.png") });
        item.reviewRound = {
          phase: "waiting",
          automatic: true,
          findings: 1,
          reason: "checkpoint-moved",
        };
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.nextStart.checkpointMoved)).toBeVisible();
        await expect(
          area.getByRole("button", { name: t.conversation.nextStart.retry, exact: true }),
        ).toHaveCount(0);
        await expect(startReview).toHaveCount(1);
        await expect(startReview).toBeVisible();
        await expect(
          area.getByRole("button", {
            name: t.conversation.startStage(t.workflows.feature.stages.review),
            exact: true,
          }),
        ).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("checkpoint-moved.png") });
      });
