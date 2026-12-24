// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { dialogDiff } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { checksLine, openChecksLine } from "./support/checks-line";
import { stubLanguagePreference } from "./support/language-preference";
for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 1024, 768, 390])
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const))
      for (const scenario of ["failed-checks"] as const)
        test(`Review blockers ${scenario} ${language} ${width} ${scheme}`, async ({
          page,
        }, info) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.emulateMedia({ colorScheme: scheme });
          await page.addInitScript(
            (value) => localStorage.setItem("stintwork.theme", value),
            scheme,
          );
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
          item.checkExecution = null;
          const output =
            "External 原文 " +
            "x".repeat(4000) +
            "\n" +
            "details\n".repeat(80) +
            "failed test: example";
          const executionId = "12345678-1234-1234-1234-123456789abc";
          item.checkCommands = [{ name: "Test", command: "test 原文" }];
          item.checks = [
            {
              name: "Test",
              command: "test 原文",
              executionId,
              outputLength: output.length,
              status: "failed",
              commit,
              durationMs: 42,
              outputExcerpt: `${output}\nCommand exited with status 7.`,
            },
          ];
          item.latestCheckExecution = {
            id: executionId,
            workItem: item.slug,
            commit,
            startedAt: "2026-10-26T11:01:00.000Z",
            endedAt: "2026-10-26T11:01:00.042Z",
            results: item.checks,
          };
          item.stints = [
            summarizeStint({
              ...active,
              id: "review-stint",
              stage: "review",
              ticket: null,
              status: "finished",
              waiting: false,
              endedAt: "2026-10-26T11:00:00Z",
              checkpointCommit: commit,
              events: [],
              handoff: {
                stint: "review-stint",
                agent: active.agent,
                stoppedAt: "Done",
                unresolved: "None",
                nextStep: language === "en" ? "Review the findings." : "请审查这些发现。",
              },
              findings: { commit, findings: [] },
            }),
          ];
          snapshot.attentionItems = [];
          const conditions = [
            {
              id: "review",
              ready: true,
              label: { text: "Latest Review stint finished", code: "gate.reviewFinished" },
              action: { text: "Start Review", code: "gate.recordFindings" },
            },
            {
              id: "checks",
              ready: false,
              label: {
                text: "Checks failed: Test",
                code: "gate.checksFailedNames",
                params: { names: "Test" },
              },
              action: { text: "Run checks", code: "gate.runChecks" },
            },
          ];
          await page.route("**/api/work-items/*/diff", (route) =>
            route.fulfill({ json: { ...dialogDiff, files: [] } }),
          );
          await page.route("**/api/stints/review-stint", (route) =>
            route.fulfill({
              json: {
                stint: {
                  ...active,
                  ...item.stints[0],
                  events: [
                    {
                      type: "message",
                      id: "history",
                      text: "Earlier exchange 原文\n\n".repeat(100),
                    },
                  ],
                },
              },
            }),
          );
          const calls: {
            path: string;
            body: Record<string, unknown>;
          }[] = [];
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
          );
          await page.route("**/api/work-items/*/close-stage", (route) => {
            if (route.request().method() === "POST") {
              calls.push({ path: "close", body: route.request().postDataJSON() });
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
                requirements: conditions,
              },
            });
          });
          await page.route("**/api/work-items/*/findings/*", (route) => {
            const body = route.request().postDataJSON();
            const sendBack = route.request().url().endsWith("send-back");
            calls.push({ path: sendBack ? "send-back" : "decision", body });
            if (!sendBack) {
              item.reviewDecisions = [
                {
                  kind: "finding",
                  id: body.ids[0],
                  status: "accepted",
                  reason: body.reason,
                  by: "Developer",
                  at: "2026-10-26T12:00:00Z",
                },
              ];
              const condition = conditions.find((entry) => entry.id === "findings");
              if (condition) {
                condition.label.text = en.coreText["gate.findingsUndecided"]({ count: "1" });
                Object.assign(condition.label, { params: { count: "1" } });
              }
            }
            return route.fulfill({
              json: sendBack
                ? { decisions: [{ kind: "finding", id: body.ids[0], status: "sent-back" }] }
                : {
                    decision: {
                      kind: "finding",
                      id: body.ids[0],
                      status: "accepted",
                      reason: body.reason,
                    },
                  },
            });
          });
          await page.route("**/checks/output?*", (route) => {
            expect(new URL(route.request().url()).searchParams.get("execution")).toBe(executionId);
            return route.fulfill({ body: output, contentType: "text/plain" });
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const conversation = page.getByRole("region", { name: t.conversation.title });
          const row = checksLine(conversation);
          await expect(row).toContainText(t.review.checks.lineFailed(1));
          await expect(row).toContainText("Test");
          await expect(row).toContainText(`42 ${t.timeline.millisecond}`);
          const checks = await openChecksLine(conversation, t.review.checks.latest);
          await expect(checks.getByText(`42 ${t.timeline.millisecond}`)).toBeVisible();
          await expect(checks).toContainText("failed test: example");
          await expect(checks).toContainText(t.review.checks.exited("7"));
          await expect(checks).not.toContainText("External");
          const disclosure = checks.getByRole("button", {
            name: t.review.checks.commandOutput("Test"),
          });
          await expect(disclosure).toHaveAttribute("aria-expanded", "false");
          {
            await page.screenshot({ path: info.outputPath("check-excerpt.png") });
            await disclosure.focus();
            await page.keyboard.press("Enter");
            await expect(checks.getByText("test 原文")).toBeVisible();
            const log = checks.getByRole("log", { name: t.review.checks.output("Test") });
            await expect(log).toContainText(t.review.checks.fullOutput("Test"));
            const code = log.getByRole("region");
            expect(await code.textContent()).toBe(output);
            await code.focus();
            // Let Chrome finish horizontal keyboard scrolling before switching axes.
            await code.evaluate((el) => {
              el.addEventListener(
                "scrollend",
                () => {
                  el.dataset.scrolled = "true";
                },
                { once: true },
              );
            });
            await page.keyboard.press("ArrowRight");
            await expect(code).toHaveAttribute("data-scrolled", "true");
            expect(await code.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
            await page.keyboard.press("PageDown");
            await expect.poll(() => code.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
            await code.evaluate((el) => el.scrollTo(0, 0));
            await log.scrollIntoViewIfNeeded();
            await expect(code).toBeInViewport();
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("check-output.png") });
            await disclosure.focus();
            await page.keyboard.press("Space");
            await expect(disclosure).toBeFocused();
            await expect(log).toBeHidden();
          }
          const requests = page.getByRole("region", { name: t.conversation.requests });
          const approve = requests.getByRole("button", {
            name: t.conversation.closeStage.approveFailed,
          });
          await expect(approve).toBeEnabled();
          await expect(
            requests.getByText(t.conversation.closeStage.failedCheckSummary(1, "Test"), {
              exact: false,
            }),
          ).toBeVisible();
          await requests
            .getByRole("button", {
              name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
            })
            .click();
          const card = requests.getByRole("region", {
            name: t.conversation.closeStage.approveFailed,
          });
          const footer = card.locator("[data-request-actions]");
          await expect(footer).toBeInViewport({ ratio: 1 });
          if (width === 1440) {
            const primaryBox = await footer.locator("button.bg-primary").boundingBox();
            const footerBox = await footer.boundingBox();
            expect(primaryBox).not.toBeNull();
            expect(footerBox).not.toBeNull();
            expect(
              Math.abs(primaryBox!.x + primaryBox!.width - footerBox!.x - footerBox!.width),
            ).toBeLessThanOrEqual(1);
          }
          await assertLayout(page);
          await expect(
            card.getByRole("button", { name: t.review.findings.runAgain }),
          ).toBeVisible();
          await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
          {
            await expect(card.getByText(t.conversation.closeStage.failedWarning)).toHaveCount(0);
            const trigger = card.getByRole("button", {
              name: t.conversation.closeStage.approveFailed,
            });
            await trigger.focus();
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog");
            await expect(
              dialog.getByRole("heading", { name: t.conversation.closeStage.failedTitle }),
            ).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
            await trigger.click();
            await dialog.getByRole("button", { name: t.review.findings.cancel }).click();
            await expect(dialog).toBeHidden();
            await trigger.click();
            await expect(
              dialog.getByRole("button", { name: t.conversation.closeStage.approveAnyway }),
            ).toBeDisabled();
            await dialog
              .getByRole("radio", { name: t.conversation.closeStage.failedReasons[3] })
              .check();
            await dialog
              .getByRole("textbox", { name: t.conversation.closeStage.failedOtherDetails })
              .fill("Known failure");
            await expect(dialog.getByText("Test", { exact: true })).toBeVisible();
            await expect(dialog.getByText(commit, { exact: true })).toHaveCount(0);
            await expect(dialog).toHaveCSS("opacity", "1");
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("failed-check-reason.png") });
            await dialog
              .getByRole("button", { name: t.conversation.closeStage.approveAnyway })
              .focus();
            await page.keyboard.press("Enter");
            await expect
              .poll(() => calls.find((entry) => entry.path === "close")?.body.failedChecksReason)
              .toBe("Known failure");
          }
        });
