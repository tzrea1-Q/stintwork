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
      for (const scenario of ["findings", "stale", "failed-checks"] as const)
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
          const findings = ["First finding", "Second finding"].map((title, index) => ({
            id: `review:${index + 1}`,
            axis: "Spec" as const,
            severity: "major" as const,
            path: "src/example.ts",
            line: index + 1,
            title,
            body: "Needs a decision.",
          }));
          item.workflow = "feature";
          item.stage = "review";
          item.column = "review";
          item.stages = {};
          item.activeStint = null;
          item.headCommit = commit;
          item.reviewDecisions = [];
          item.checkExecution = null;
          item.checks = [
            {
              name: "Test",
              command: "test",
              status: "failed",
              commit,
              durationMs: 42,
              outputExcerpt: "failed test: example",
            },
          ];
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
              findings: { commit, findings: scenario === "findings" ? findings : [] },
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
            ...(scenario === "findings"
              ? [
                  {
                    id: "findings",
                    ready: false,
                    label: {
                      text: "2 findings need your decision",
                      code: "gate.findingsUndecided",
                      params: { count: "2" },
                    },
                    action: { text: "Decide findings", code: "gate.decideFindings" },
                  },
                ]
              : []),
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
            ...(scenario === "stale"
              ? [
                  {
                    id: "freshness",
                    ready: false,
                    label: { text: "Evidence is stale" },
                    action: { text: "Refresh evidence" },
                  },
                ]
              : []),
          ];
          const calls: { path: string; body: Record<string, unknown> }[] = [];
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
            return route.fulfill({
              json: sendBack
                ? { decisions: [{ kind: "finding", id: body.ids[0], status: "sent-back" }] }
                : {
                    decision: {
                      kind: "finding",
                      id: body.id,
                      status: "accepted",
                      reason: body.reason,
                    },
                  },
            });
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const conversation = page.getByRole("region", { name: t.conversation.title });
          await expect(conversation.getByText(t.review.checks.duration(42))).toBeVisible();
          await expect(conversation.getByText("failed test: example")).toBeVisible();
          await expect(
            conversation.getByRole("link", { name: t.review.checks.fullOutput("Test") }),
          ).toHaveAttribute("href", /\/checks\/output\?/);
          const requests = page.getByRole("region", { name: t.conversation.requests });
          const approve = requests.getByRole("button", {
            name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          await expect(approve).toBeDisabled();
          await expect(
            requests.getByText(
              t.conversation.closeStage.approvalBlocked(
                scenario === "failed-checks"
                  ? t.coreText["gate.checksFailedNames"]({ names: "Test" })
                  : scenario === "findings"
                    ? `${t.coreText["gate.findingsUndecided"]({ count: "2" })}, ${t.coreText["gate.checksFailedNames"]({ names: "Test" })}`
                    : `${t.coreText["gate.checksFailedNames"]({ names: "Test" })}, Evidence is stale`,
              ),
            ),
          ).toBeVisible();
          await requests
            .getByRole("button", {
              name: t.conversation.closeStage.ready(t.workflows.feature.stages.review),
            })
            .click();
          const card = requests.getByRole("region", {
            name: t.conversation.closeStage.title(t.workflows.feature.stages.ship),
          });
          await assertLayout(page);
          if (scenario === "findings" && width === 1440) {
            const box = await card.boundingBox();
            expect(box).not.toBeNull();
            expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(900);
            await expect(
              card.getByRole("article", { name: "First finding" }).getByText("Needs a decision."),
            ).toHaveCount(0);
          }
          await expect(card.getByRole("button", { name: t.review.checks.run })).toHaveClass(
            /border/,
          );
          await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
          if (scenario === "failed-checks") {
            const trigger = card.getByRole("button", {
              name: t.conversation.closeStage.approveFailed,
            });
            await trigger.focus();
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog");
            await expect(
              dialog.getByRole("heading", { name: t.conversation.closeStage.approveFailedConfirm }),
            ).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
            await trigger.click();
            await dialog.getByRole("button", { name: t.review.findings.cancel }).click();
            await expect(dialog).toBeHidden();
            await trigger.click();
            await expect(
              dialog.getByRole("button", { name: t.conversation.closeStage.approveFailedConfirm }),
            ).toBeDisabled();
            await dialog
              .getByRole("textbox", { name: t.conversation.closeStage.failedReason })
              .fill("Known failure");
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("failed-check-reason.png") });
            await dialog
              .getByRole("button", { name: t.conversation.closeStage.approveFailedConfirm })
              .focus();
            await page.keyboard.press("Enter");
            await expect
              .poll(() => calls.find((entry) => entry.path === "close")?.body.failedChecksReason)
              .toBe("Known failure");
          } else if (scenario === "findings") {
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.approveFailed }),
            ).toHaveCount(0);
            const first = card.getByRole("article", { name: "First finding" });
            await first.getByRole("button", { name: t.review.findings.accept }).click();
            const acceptance = page.getByRole("dialog");
            await assertLayout(page);
            await page.screenshot({ path: info.outputPath("finding-acceptance.png") });
            await acceptance
              .getByRole("textbox", { name: t.review.findings.reason })
              .fill("Accepted");
            await acceptance.getByRole("button", { name: t.review.findings.save }).click();
            await expect
              .poll(() => calls.find((entry) => entry.path === "decision")?.body.id)
              .toBe("review:1");
            await expect(acceptance).toBeHidden();
            const send = card.getByRole("button", {
              name: t.review.findings.sendBack("Second finding"),
            });
            await send.focus();
            await page.keyboard.press("Enter");
            await expect
              .poll(() => calls.find((entry) => entry.path === "send-back")?.body.ids)
              .toEqual(["review:2"]);
          } else {
            await expect(
              card.getByRole("button", { name: t.conversation.closeStage.approveFailed }),
            ).toHaveCount(0);
          }
        });
