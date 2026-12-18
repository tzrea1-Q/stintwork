// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { type Stint, summarizeStint } from "@stintwork/core";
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
          recovery: undefined,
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
            unresolved: "None",
            nextStep: "Review",
          },
        };
        const reReview = {
          ...review,
          id: "re-review",
          startedAt: "2026-10-26T13:00:00Z",
          checkpointCommit: "fix-commit",
          findings: {
            findings: [{ ...review.findings.findings[0], id: "r2:1" }],
            commit: "fix-commit",
          },
          cause: { stage: "review", commit: "fix-commit", reReview: { fixStintId: "fix" } },
        };
        item.stints = [fix, review].map(summarizeStint);
        item.activeStint = { ...fix, status: "running", endedAt: null };
        item.reviewRound = { phase: "fixing", automatic: true, findings: 1 };
        let socket: WebSocketRoute | undefined;
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        await page.routeWebSocket("**/api/live", (connection) => {
          socket = connection;
          connection.send(JSON.stringify(snapshot));
        });
        const history: Record<string, Stint> = { review, fix, [reReview.id]: reReview };
        await page.route("**/api/stints/*", (route) =>
          route.fulfill({ json: { stint: history[route.request().url().split("/").pop() ?? ""] } }),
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
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const copy = t.conversation.reviewRound;
        const first = conversation.getByRole("region", { name: copy.title(1), exact: true });
        const second = conversation.getByRole("region", { name: copy.title(2), exact: true });
        const startReview = page.getByRole("button", {
          name: t.conversation.startStage(t.workflows.feature.stages.review),
          exact: true,
        });
        await expect(area.getByText(t.conversation.reviewRound.fixing(1, "Codex"))).toBeVisible();
        await expect(
          first.getByRole("status").filter({ hasText: copy.fixing(1, "Codex") }),
        ).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("fixing.png") });
        item.activeStint = null;
        item.reviewRound = { phase: "checking", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.reviewRound.checking)).toBeVisible();
        await expect(first.getByRole("status").filter({ hasText: copy.checking })).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("checking.png") });
        item.activeStint = { ...reReview, status: "running", endedAt: null, findings: undefined };
        item.reviewRound = { phase: "re-reviewing", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(area.getByText(t.conversation.reviewRound.reReviewing("Codex"))).toBeVisible();
        await expect(
          first.getByRole("status").filter({ hasText: copy.reReviewing("Codex") }),
        ).toBeVisible();
        await expect(startReview).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("re-reviewing.png") });
        item.activeStint = null;
        item.stints = [reReview, fix, review].map(summarizeStint);
        item.reviewRound = { phase: "waiting", automatic: true, findings: 1 };
        socket?.send(JSON.stringify(snapshot));
        await expect(
          conversation.getByRole("button", { name: new RegExp(t.conversation.nextStart.reReview) }),
        ).toBeVisible();
        await expect(first.getByText("Validate input")).toHaveCount(2);
        await expect(first.getByText("Check input")).toHaveCount(2);
        await expect(second).toHaveCount(0);
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("waiting-findings.png") });
        fix.handoff.unresolved = "Needs follow-up";
        item.stints = [fix, review].map(summarizeStint);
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
        await expect(first.getByText(/Needs follow-up/)).toBeVisible();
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

        fix.handoff.unresolved = "None";
        const rawReply = "Malformed report 原文";
        const failed: Stint = {
          ...reReview,
          findings: {
            commit: "fix-commit",
            findings: null,
            error: "stint.findingsRepairFailed",
            rawReply,
          },
          events: [{ type: "message", collection: "findings", id: "raw", text: rawReply }],
        };
        const independent: Stint = {
          ...review,
          id: "independent",
          startedAt: "2026-10-26T14:00:00Z",
          checkpointCommit: "fix-commit",
          findings: { commit: "fix-commit", findings: [] },
          events: [{ type: "message", id: "answer", text: "Independent answer 原文" }],
        };
        history[failed.id] = failed;
        history[independent.id] = independent;
        item.stints = [failed, fix, review].map(summarizeStint);
        item.reviewRound = { phase: "waiting", automatic: true, reason: "report-invalid" };
        socket?.send(JSON.stringify(snapshot));
        await expect(first.getByText(copy.unknown)).toBeVisible();
        await expect(first.getByText(copy.failed)).toBeVisible();
        await expect(first.getByText(t.conversation.nextStart.findingCount(0))).toHaveCount(0);
        item.activeStint = {
          ...independent,
          status: "running",
          endedAt: null,
          findings: undefined,
        };
        item.reviewRound = { phase: "reviewing", automatic: false };
        socket?.send(JSON.stringify(snapshot));
        await expect(
          second.getByRole("status").filter({ hasText: copy.reviewing("Codex") }),
        ).toBeVisible();
        item.activeStint = null;
        item.stints.unshift(summarizeStint(independent));
        item.reviewRound = { phase: "waiting", automatic: false, findings: 0 };
        socket?.send(JSON.stringify(snapshot));
        for (const opened of ["live", "reopened"]) {
          if (opened === "reopened") await page.reload();
          await expect(second.getByText(t.conversation.nextStart.findingCount(0))).toBeVisible();
          await expect(second.getByText("Independent answer 原文")).toHaveCount(1);
          await expect(first.getByText(copy.failed)).toBeVisible();
          await expect(first.getByRole("alert")).toContainText(
            t.coreText["stint.findingsRepairFailed"],
          );
          await expect(first.getByText(copy.checksUnknown)).toBeVisible();
          await expect(conversation.getByText("Validate input")).toHaveCount(1);
          await expect(conversation.getByText("Check input")).toHaveCount(1);
          await expect(conversation.getByRole("heading", { name: copy.title(3) })).toHaveCount(0);
          const original = first.getByRole("button", { name: t.review.findings.rawReply });
          await expect(first.getByText(rawReply)).toHaveCount(0);
          await original.focus();
          await page.keyboard.press("Enter");
          await expect(first.getByText(rawReply)).toBeVisible();
          await first
            .getByText(copy.failed)
            .evaluate((element) => element.scrollIntoView({ block: "center" }));
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`rounds-${opened}.png`) });
        }
        const missing = {
          ...independent,
          id: "missing",
          startedAt: "2026-10-26T15:00:00Z",
          findings: undefined,
          events: [],
        };
        history[missing.id] = missing;
        item.stints.unshift(summarizeStint(missing));
        item.reviewRound = { phase: "waiting", automatic: false, reason: "report-invalid" };
        socket?.send(JSON.stringify(snapshot));
        const third = conversation.getByRole("region", { name: copy.title(3) });
        await expect(third.getByText(copy.unknown)).toBeVisible();
        await expect(third.getByText(copy.missing)).toBeVisible();
        await expect(second).toContainText(t.review.findings.history.trim());
        await expect(third.getByText(t.conversation.nextStart.findingCount(0))).toHaveCount(0);
      });
