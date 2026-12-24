// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { summarizeStint } from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { largeRequestFixture } from "./requests.fixture";
import { stubLanguagePreference } from "./support/language-preference";

for (const language of ["en", "zh-CN"] as const)
  for (const width of [1440, 390])
    for (const scheme of width === 1440 ? (["light", "dark"] as const) : (["light"] as const))
      for (const scenario of ["open", "follow-ups", "limit"] as const)
        test(`review findings ${scenario} ${language} ${width} ${scheme}`, async ({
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
          const findings = Array.from({ length: 7 }, (_, index) => ({
            id: `review:${index + 1}`,
            axis: "Spec" as const,
            severity: "major" as const,
            path: `src/a-long-path/example-${index}.ts`,
            line: index + 1,
            title: `Finding ${index + 1}: a long title that should wrap comfortably within the review gate card`,
            body: "Details of this finding.",
          }));
          item.workflow = "feature";
          item.stage = "review";
          item.column = "review";
          item.stages = {};
          item.activeStint = null;
          item.headCommit = commit;
          item.reviewDecisions = [];
          item.riskyPaths = [];
          item.memoryProposals = [];
          item.reviewRound = {
            phase: "waiting",
            automatic: false,
            reason: scenario === "limit" ? "fix-limit" : undefined,
            automaticFixes: scenario === "limit" ? 3 : 0,
          };
          const review = summarizeStint({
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
            findings: { commit, findings },
          });
          item.stints = [review];
          if (scenario === "follow-ups") {
            const fix = {
              ...review,
              id: "fix",
              kind: "fix" as const,
              startedAt: "2026-10-26T11:01:00Z",
              findings: undefined,
              findingIds: [findings[0].id],
              cause: {
                stage: "review",
                commit,
                automaticFix: {
                  reviewStintId: review.id,
                  reportCommit: commit,
                  reportDigest: "a".repeat(64),
                },
              },
            };
            const next = {
              ...review,
              id: "rereview",
              startedAt: "2026-10-26T11:02:00Z",
              cause: { stage: "review", commit, reReview: { fixStintId: "fix" } },
              findings: {
                commit,
                findings: [{ ...findings[0], id: "follow-up", severity: "minor" as const }],
                earlier: [{ id: findings[0].id, status: "fixed" as const, note: "Fixed." }],
              },
            };
            item.stints = [next, fix, review];
          }
          snapshot.attentionItems = [];
          await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
          await page.routeWebSocket("**/api/live", (socket) =>
            socket.send(JSON.stringify(snapshot)),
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
                    id: "findings",
                    ready: false,
                    label: { text: "Findings" },
                    action: { text: "Decide" },
                  },
                ],
              },
            }),
          );
          let sent: unknown;
          await page.route("**/api/work-items/*/findings/send-back", (route) => {
            sent = route.request().postDataJSON();
            return route.fulfill({ json: { decisions: [] } });
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          const card = page.locator("[data-gate-card]");
          await expect(card).toBeVisible();
          await assertLayout(page);
          await page.screenshot({ path: info.outputPath(`review-${scenario}.png`) });
          if (scenario === "limit")
            await expect(card.getByText(t.review.findings.fixLimit)).toBeVisible();
          if (scenario === "follow-ups")
            await expect(card.getByText(t.review.findings.followUps(1))).toBeVisible();
          if (scenario === "open") {
            await card.getByRole("checkbox", { name: findings[0].title }).uncheck();
            await card
              .getByRole("button", { name: t.review.findings.sendSelected(6, "Codex") })
              .click();
            await expect
              .poll(() => sent)
              .toMatchObject({ ids: findings.slice(1).map(({ id }) => id) });
          }
        });
