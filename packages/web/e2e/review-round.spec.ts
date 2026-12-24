// SPDX-License-Identifier: Apache-2.0
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { type Stint, summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { checksLine, openChecksLine } from "./support/checks-line";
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
        const commit = "1234abcd".repeat(5);
        item.headCommit = commit;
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
          checkpointCommit: commit,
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
          checkpointCommit: commit,
          findings: {
            findings: [{ ...review.findings.findings[0], id: "r2:1", severity: "nit" as const }],
            commit,
          },
          cause: { stage: "review", commit, reReview: { fixStintId: "fix" } },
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
                  label: { text: "Checks have not passed", code: "gate.checksMissing" },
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
        await expect(
          first.getByText(t.review.findings.severities.nit, { exact: true }),
        ).toHaveClass(/bg-stopped-soft/);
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
            executionId: "failed",
            command: "test",
            status: "failed",
            commit,
            durationMs: 10,
            outputExcerpt: "Failed",
          },
        ];
        item.latestCheckExecution = {
          id: "failed",
          workItem: item.slug,
          commit,
          startedAt: "2026-10-26T12:10:00Z",
          endedAt: "2026-10-26T12:11:00Z",
          results: item.checks,
        };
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
            commit,
            findings: null,
            error: "stint.findingsRepairFailed",
            rawReply,
            firstRawReply: rawReply,
            errorDetail: "Connection lost",
          },
          events: [
            { type: "message", collection: "findings", id: "raw", text: rawReply },
            {
              type: "message",
              collection: "findings",
              id: "repair",
              text: "Partial correction 原文",
            },
          ],
        };
        const independent: Stint = {
          ...review,
          id: "independent",
          startedAt: "2026-10-26T14:00:00Z",
          checkpointCommit: commit,
          findings: { commit, findings: [] },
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
          await expect(first.getByText("Partial correction 原文")).toBeVisible();
          await expect(first.getByText("Connection lost")).toBeVisible();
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
        await expect(area.getByText(copy.invalid)).toBeVisible();
        await expect(startReview).toHaveCount(1);
        await expect(
          area.getByRole("button", {
            name: t.conversation.startStage(t.workflows.feature.stages.review),
            exact: true,
          }),
        ).toBeVisible();
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("missing-review.png") });
        await expect(second).toContainText(t.review.findings.history.trim());
        await expect(third.getByText(t.conversation.nextStart.findingCount(0))).toHaveCount(0);

        // Replay a successful independent review after an override and a same-commit rerun.
        item.stints = [independent, failed, fix, review].map(summarizeStint);
        item.reviewRound = { phase: "waiting", automatic: false, findings: 0 };
        const command = { name: "Tests", command: "test 原文" };
        const output = "original output 原文\nfirst failure";
        const executionId = "a".repeat(36);
        const failure = {
          ...command,
          commit,
          executionId,
          durationMs: 42,
          status: "failed" as const,
          outputExcerpt: "first failure",
          outputLength: output.length,
        };
        item.checkCommands = [command];
        item.checks = [failure];
        item.reviewChecks = [
          {
            workItem: item.slug,
            id: executionId,
            commit,
            fixStintId: fix.id,
            startedAt: "2026-10-26T12:10:00Z",
            endedAt: "2026-10-26T12:11:00Z",
            results: [failure],
          },
        ];
        const checks = t.review.checks;
        item.checks = [{ ...failure, executionId: "initial-latest" }];
        item.latestCheckExecution = {
          ...item.reviewChecks[0],
          id: "initial-latest",
          fixStintId: undefined,
          startedAt: "2026-10-26T20:00:00Z",
          endedAt: "2026-10-26T20:01:00Z",
          results: item.checks,
        };
        await page.route("**/checks/output?*", (route) =>
          route.fulfill({
            body:
              new URL(route.request().url()).searchParams.get("execution") === executionId
                ? output
                : "rerun passed",
          }),
        );
        socket?.send(JSON.stringify(snapshot));
        const original = await openChecksLine(first, checks.line);
        const latest = await openChecksLine(conversation, checks.latest);
        await expect(original).toContainText("first failure");
        await expect(latest).toContainText("first failure");
        const reason = "  Known failure 原文\nFollow up tomorrow.  ";
        item.reviewRound = undefined;
        item.stage = "ship";
        item.column = "ship";
        item.stages.review = {
          approved: {
            by: "Developer",
            at: "2026-10-26T16:00:00Z",
            commit,
            failedChecks: {
              reason,
              checks: [
                { name: command.name, commit },
                { name: "Lint", commit },
              ],
            },
          },
        };
        socket?.send(JSON.stringify(snapshot));
        const warning = t.conversation.closeStage.failedChecksApproved;
        const row = conversation.getByRole("button", { name: new RegExp(warning) });
        await expect(row).toHaveAttribute("aria-expanded", "false");
        item.checks = [
          {
            ...failure,
            status: "passed",
            executionId: "b".repeat(36),
            outputExcerpt: "rerun passed",
            outputLength: "rerun passed".length,
          },
        ];
        item.latestCheckExecution = {
          ...item.reviewChecks[0],
          fixStintId: undefined,
          startedAt: "2026-10-26T20:00:00Z",
          endedAt: "2026-10-26T20:01:00Z",
          id: "b".repeat(36),
          results: item.checks,
        };
        socket?.send(JSON.stringify(snapshot));
        for (const replay of [false, true]) {
          if (replay) await page.reload();
          // The rerun belongs to Ship, so its row is new there and starts collapsed.
          await openChecksLine(conversation, checks.latest);
          await expect(latest.getByText(checks.statuses.passed)).toBeVisible();
          await expect(row.getByRole("img", { name: t.conversation.event.warning })).toBeVisible();
          await expect(row).toHaveAttribute("aria-expanded", "false");
          await row.scrollIntoViewIfNeeded();
          await assertLayout(page);
          if (replay) await page.screenshot({ path: info.outputPath("override.png") });
          await row.focus();
          await page.keyboard.press("Enter");
          await openChecksLine(first, checks.line);
          const record = conversation.getByRole("region", { name: warning, exact: true });
          for (const name of ["Tests", "Lint"])
            await expect(record.getByText(`${name} · ${commit}`)).toBeVisible();
          expect(await record.getByText("Known failure", { exact: false }).textContent()).toBe(
            reason,
          );
          await record.scrollIntoViewIfNeeded();
          if (replay) await page.screenshot({ path: info.outputPath("override-expanded.png") });
          await expect(original.getByText(checks.statuses.failed)).toBeVisible();
          await expect(original).toContainText("first failure");
          await expect(checksLine(second)).toHaveCount(0);
          await original.getByRole("button", { name: checks.commandOutput(command.name) }).focus();
          await page.keyboard.press("Enter");
          const log = original.getByRole("log", { name: checks.output(command.name) });
          await expect(log).toContainText(checks.fullOutput(command.name));
          expect(await log.getByRole("region").textContent()).toBe(output);
          await expect(original).not.toContainText("rerun passed");
          await expect(original.getByText(checks.statuses.passed)).toHaveCount(0);
          await original.evaluate((el) => el.scrollIntoView({ block: "center" }));
          await assertLayout(page);
          if (replay) await page.screenshot({ path: info.outputPath("historical-check.png") });
        }
      });
